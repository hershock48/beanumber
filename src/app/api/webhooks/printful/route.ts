/**
 * POST /api/webhooks/printful?key=PRINTFUL_WEBHOOK_SECRET
 *
 * Printful calls this as an order moves. v1 webhooks are not signed,
 * so the shared secret rides in the URL; anything without it is 401.
 * Registered by POST /api/admin/printful/setup-webhook.
 *
 *   package_shipped   mark the row Shipped, store tracking, email the
 *                     buyer, start the drip clock at ship + 3 days
 *                     (same as the in-house ship button). A reorder
 *                     gets the short email and no drip.
 *   order_failed, order_canceled, order_put_hold
 *                     record the status and alert Kevin
 *   order_remove_hold, order_updated
 *                     record the status
 *
 * Rows are found by Printful's order id first, then by external_id
 * (our fulfillment uuid without its dashes, src/lib/printful/external-id.ts). Always 200 once the secret checks out, so
 * Printful does not retry an event we simply do not recognise.
 */

import { NextRequest, NextResponse } from 'next/server';
import { and, eq, ne, or, sql } from 'drizzle-orm';
import { db } from '@/lib/db/client';
import { donors, fulfillments } from '@/lib/db/schema';
import { sendEmail } from '@/lib/email';
import { getEmailConfig } from '@/lib/env';
import { shippedEmail } from '@/lib/printful/shipped-email';
import { notesSayMonthly, notesSayReorder, sameNumberAsFromNotes } from '@/lib/printful/orders-copy';
import { fulfillmentIdFromExternal } from '@/lib/printful/external-id';
import { getDripFacts } from '@/lib/drip-facts';
import { mayEnter } from '@/lib/drip-rules';

interface PrintfulEvent {
  type: string;
  created?: number;
  data?: {
    order?: { id?: number; external_id?: string | null; status?: string };
    shipment?: {
      id?: number;
      carrier?: string;
      service?: string;
      tracking_number?: string;
      tracking_url?: string;
      ship_date?: string;
    };
    reason?: string;
  };
}

export async function POST(request: NextRequest) {
  const secret = process.env.PRINTFUL_WEBHOOK_SECRET;
  const key = request.nextUrl.searchParams.get('key');
  if (!secret || key !== secret) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  let event: PrintfulEvent;
  try {
    event = (await request.json()) as PrintfulEvent;
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }

  const order = event.data?.order;
  const orderId = order?.id != null ? String(order.id) : null;
  const externalId = order?.external_id || null;
  console.log('[printful-webhook]', event.type, 'order', orderId, 'external', externalId);

  if (!orderId && !externalId) {
    return NextResponse.json({ received: true, ignored: 'no order on event' });
  }

  const conditions = [];
  if (orderId) conditions.push(eq(fulfillments.printfulOrderId, orderId));
  const rowId = fulfillmentIdFromExternal(externalId);
  if (rowId) conditions.push(eq(fulfillments.id, rowId));
  if (conditions.length === 0) {
    return NextResponse.json({ received: true, ignored: 'no order we know on event' });
  }
  const rows = await db
    .select()
    .from(fulfillments)
    .where(conditions.length === 1 ? conditions[0] : or(...conditions))
    .limit(1);
  const row = rows[0];
  if (!row) {
    console.warn('[printful-webhook] no fulfillment row for order', orderId, externalId);
    return NextResponse.json({ received: true, ignored: 'unknown order' });
  }

  // Another shirt with a number the buyer already holds: they are past
  // the reveal and the drip, and the number stays theirs whatever
  // happens to this order.
  const reorder = notesSayReorder(row.notes);

  try {
    switch (event.type) {
      case 'package_shipped': {
        const s = event.data?.shipment || {};
        await db
          .update(fulfillments)
          .set({
            shipping: 'Shipped',
            production: 'Printful',
            printfulStatus: order?.status || 'fulfilled',
            printfulOrderId: row.printfulOrderId || orderId,
            tracking: s.tracking_number || row.tracking,
            trackingUrl: s.tracking_url || row.trackingUrl,
            shippedAt: new Date(),
            lastError: null,
            updatedAt: new Date(),
          })
          .where(eq(fulfillments.id, row.id));
        if (!reorder) await startDripClock(row.buyerEmail);
        await emailBuyerShipped(row.buyerEmail, row.buyerName, row.productId, row.size, s.tracking_url, s.carrier, notesSayMonthly(row.notes), sameNumberAsFromNotes(row.notes), reorder);
        break;
      }
      case 'order_failed':
      case 'order_canceled':
      case 'order_put_hold': {
        const status = event.type === 'order_failed' ? 'failed' : event.type === 'order_canceled' ? 'canceled' : 'onhold';
        const reason = event.data?.reason || '';
        // A canceled piece never prints, so its number goes back to the
        // pool instead of sitting on the "printing" page forever. Failed
        // and on-hold keep theirs: Retry prints the same number.
        // A reorder keeps its number on the row: it was never from the
        // pool, and it stays the buyer's. A canceled reorder is over (a
        // canceled row has no Retry): Kevin refunds, and the sponsor can
        // order again from the card, which makes a new row.
        const freeNumber = status === 'canceled' && row.orderNumber != null && !row.shippedAt && !reorder;
        // A sticker and the piece it follows carry one number. When one
        // of the two is canceled the other still has it, so the number
        // is not free and the alert must not say it is.
        const stillCarried =
          freeNumber && row.orderNumber != null
            ? (
                await db
                  .select({ id: fulfillments.id })
                  .from(fulfillments)
                  .where(and(eq(fulfillments.orderNumber, row.orderNumber), ne(fulfillments.id, row.id)))
                  .limit(1)
              ).length > 0
            : false;
        const released = freeNumber
          ? stillCarried
            ? ` (number #${row.orderNumber} taken off this row; the other piece in the order still carries it)`
            : ` (number #${row.orderNumber} released)`
          : '';
        await db
          .update(fulfillments)
          .set({
            printfulStatus: status,
            lastError: (reason || event.type) + released,
            ...(freeNumber ? { orderNumber: null } : {}),
            updatedAt: new Date(),
          })
          .where(eq(fulfillments.id, row.id));
        await alertKevin(
          `[BAN] Printful order ${status}${row.orderNumber ? ` for #${row.orderNumber}` : ''}`,
          `<p>Printful reports <strong>${status}</strong> on the order for ${esc(row.buyerName)} &lt;${esc(row.buyerEmail)}&gt; (${esc(row.productId)} / ${esc(row.shirtColor)} / ${esc(row.size)}).</p>
           ${reason ? `<p><strong>Reason:</strong> ${esc(reason)}</p>` : ''}
           ${reorder && status === 'canceled' ? `<p>This was a reorder of #${row.orderNumber}, a number the buyer already holds, so the number stays theirs. If they paid, refund them in Stripe and let them know; nothing here refunds on its own.</p>` : ''}
           ${freeNumber ? `<p>${stillCarried ? `Number #${row.orderNumber} is off this piece, but the other piece in the same order still carries it, so it is not free.` : `Number #${row.orderNumber} is free again for the next order.`} If the buyer paid, refund them in Stripe and let them know; nothing here refunds on its own.</p>` : ''}
           <p>Open it in the Printful dashboard: order ${esc(orderId)}. On hold usually means a print file or address problem.</p>`
        );
        break;
      }
      case 'order_remove_hold':
      case 'order_updated': {
        await db
          .update(fulfillments)
          .set({ printfulStatus: order?.status || row.printfulStatus, updatedAt: new Date() })
          .where(eq(fulfillments.id, row.id));
        break;
      }
      default:
        console.log('[printful-webhook] unhandled type', event.type);
    }
  } catch (err) {
    console.error('[printful-webhook] handler failed:', err instanceof Error ? err.message : err);
    return NextResponse.json({ error: 'handler failed' }, { status: 500 });
  }

  return NextResponse.json({ received: true });
}

/** Same rule as the in-house ship button: drip starts 3 days after shipping. */
async function startDripClock(email: string | null): Promise<void> {
  const lowered = (email || '').toLowerCase().trim();
  if (!lowered) return;
  try {
    const donor = (
      await db.select().from(donors).where(sql`lower(${donors.email}) = ${lowered}`).limit(1)
    )[0];
    if (!donor) return;
    const d = new Date();
    d.setUTCDate(d.getUTCDate() + 3);
    const patch: Record<string, unknown> = { dripNextSend: d.toISOString().slice(0, 10), updatedAt: new Date() };
    if (!donor.dripPipeline) {
      // Same rule as the ship button: no shirt-buyer emails for a sponsor.
      const gate = mayEnter('shirt_nurture', await getDripFacts(lowered), 'shipped');
      if (!gate.ok) return;
      patch.dripPipeline = 'shirt_nurture';
      patch.dripStage = 0;
    } else if (donor.dripStage == null) {
      patch.dripStage = 0;
    }
    await db.update(donors).set(patch).where(eq(donors.id, donor.id));
  } catch (e) {
    console.warn('[printful-webhook] drip update failed:', e instanceof Error ? e.message : e);
  }
}

async function emailBuyerShipped(
  email: string | null,
  name: string | null,
  productId: string | null,
  size: string | null,
  trackingUrl: string | undefined,
  carrier: string | undefined,
  sponsoring: boolean,
  sameNumberAs: string | null,
  reorder: boolean
): Promise<void> {
  if (!email) return;
  const { subject, html } = shippedEmail({ name, productId, size, trackingUrl, carrier, sponsoring, sameNumberAs, reorder });
  // sendEmail reports a failure instead of throwing. The order email
  // promised this one, so Kevin hears about it and can send it himself.
  let error = '';
  try {
    const sent = await sendEmail({
      to: { email, name: name || email },
      from: { email: getEmailConfig().fromEmail, name: 'Kevin at Be A Number' },
      subject,
      html,
    });
    if (!sent.success) error = sent.error || 'unknown error';
  } catch (e) {
    error = e instanceof Error ? e.message : String(e);
  }
  if (error) {
    console.error('[printful-webhook] shipped email failed:', error);
    await alertKevin(
      '[BAN] A tracking email did not go out',
      `<p>An order shipped, but the tracking email to ${esc(name)} &lt;${esc(email)}&gt; failed: ${esc(error)}</p>
       ${trackingUrl ? `<p>Their tracking link: <a href="${esc(trackingUrl)}">${esc(trackingUrl)}</a></p>` : ''}`
    );
  }
}

function esc(s: string | null | undefined): string {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

async function alertKevin(subject: string, html: string): Promise<void> {
  try {
    await sendEmail({
      to: { email: process.env.KEVIN_ALERT_EMAIL || 'kevin@beanumber.org', name: 'Kevin' },
      subject,
      html,
    });
  } catch (e) {
    console.warn('[printful-webhook] alert email failed:', e instanceof Error ? e.message : e);
  }
}
