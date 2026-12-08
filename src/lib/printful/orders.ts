/**
 * Submit a fulfillment row to Printful.
 *
 * Called by the Stripe webhook right after it inserts a fulfillment
 * row for a Printful product, and by the admin retry route. Everything
 * it needs is on the row: product, color, size, recipient. It assigns
 * the shirt number (once), builds the two print-file URLs, posts the
 * order, and writes Printful's order id and status back.
 *
 * Failure is never fatal to the caller. The row keeps shipping =
 * 'Not Shipped' with printful_status = 'failed' and last_error set, it
 * shows in the admin Printful tab with a Retry button, and Kevin gets
 * the alert email. Stripe already has the money; nothing is lost.
 */

import { eq } from 'drizzle-orm';
import { db } from '@/lib/db/client';
import { fulfillments } from '@/lib/db/schema';
import { sendEmail } from '@/lib/email';
import { getProduct, getProductColor, printfulVariantId } from '@/lib/products';
import { assignNumberToFulfillment } from '@/lib/shirt-numbers';
import { notifyWatchers } from '@/lib/number-watch';
import { CUSTOM_NUMBER_PREMIUM, customNumberFromNotes, formatShirtNumber } from '@/lib/custom-numbers';
import { PACKING_SLIP_LOGO, giftNoteFromNotes, notesSayMonthly, notesSayReorder, packingSlipMessage, sameNumberAsFromNotes } from './orders-copy';
import { numberPlace, pieceName } from './shipped-email';
import { placementFiles } from './print-files';
import { toPrintfulExternalId } from './external-id';
import {
  createOrder,
  findOrderByExternalId,
  isPrintfulConfigured,
  printfulAutoConfirm,
  type PrintfulOrderInput,
} from './client';

export interface SubmitResult {
  ok: boolean;
  fulfillmentId: string;
  shirtNumber?: number;
  printfulOrderId?: string;
  status?: string;
  error?: string;
}

export { PACKING_SLIP_MESSAGE, packingSlipMessage } from './orders-copy';

export async function submitPrintfulOrder(fulfillmentId: string): Promise<SubmitResult> {
  const rows = await db.select().from(fulfillments).where(eq(fulfillments.id, fulfillmentId)).limit(1);
  const row = rows[0];
  if (!row) return { ok: false, fulfillmentId, error: 'Fulfillment row not found' };
  if (row.fulfillmentSource !== 'printful') {
    return { ok: false, fulfillmentId, error: 'Not a Printful row' };
  }
  if (row.printfulOrderId) {
    return { ok: true, fulfillmentId, printfulOrderId: row.printfulOrderId, status: row.printfulStatus || undefined, shirtNumber: row.orderNumber ?? undefined };
  }

  try {
    // The number goes on the file, so it is assigned before the order,
    // and before anything here can fail: a paid row keeps the number its
    // checkout held (or the one its buyer picked) through every retry.
    const firstAssignment = row.orderNumber == null;
    // A reorder prints the number its buyer already holds, written on
    // the row when it was made. Without one, stop: the next free number
    // would put a stranger's kid on their shirt.
    const reorder = notesSayReorder(row.notes);
    if (reorder && row.orderNumber == null) {
      throw new Error('Reorder row has no number on it, so it was not sent. The number the buyer holds has to be written on the row in the database before a retry.');
    }
    // A row that already has its number keeps it. Going through the
    // assignment would return the same number, but only after asking
    // for an Active batch, which a reorder or a retry does not need.
    const shirtNumber = row.orderNumber ?? (await assignNumberToFulfillment(fulfillmentId));
    // A picked number someone else got first: the piece still ships on
    // the next number, and Kevin refunds the premium. Only on the call
    // that assigned it, so a retry never asks for a second refund.
    // Known gap, for when picked numbers are switched on: if this
    // piece's own first submit fails before it has a number and a
    // sticker that follows it numbers it first, firstAssignment is
    // false here and a lost pick raises no alert.
    const wanted = customNumberFromNotes(row.notes);
    if (firstAssignment && wanted != null && wanted !== shirtNumber) {
      await alertKevin(
        `[BAN] Picked number ${formatShirtNumber(wanted)} was gone: refund $${CUSTOM_NUMBER_PREMIUM}`,
        `<p>${esc(row.buyerName)} &lt;${esc(row.buyerEmail)}&gt; paid to pick ${formatShirtNumber(wanted)}, but another order had it by the time theirs was paid. Their piece is printing on ${formatShirtNumber(shirtNumber)} instead.</p>
         <p>Refund the $${CUSTOM_NUMBER_PREMIUM} "Your number" line in Stripe and let them know.</p>`
      );
    }
    // The next number up just moved: tell anyone watching for it.
    if (firstAssignment) await notifyWatchers();

    if (!isPrintfulConfigured()) throw new Error('PRINTFUL_API_KEY is not set');

    const product = row.productId ? getProduct(row.productId) : null;
    // Any product with Printful variants: the seasonal pieces, and the
    // tees (in-house until TEES_VIA_PRINTFUL, but the admin test order
    // can print one before that). The variant check below does the rest.
    if (!product) {
      throw new Error(`Unknown Printful product on row: ${row.productId ?? '(none)'}`);
    }
    const color = getProductColor(product, row.shirtColor || '');
    if (!color) throw new Error(`Color "${row.shirtColor}" is not on product ${product.id}`);
    const variantId = printfulVariantId(product, color.name, row.size || '');
    if (!variantId) throw new Error(`No Printful variant for ${product.id} / ${color.name} / ${row.size}`);
    if (!row.shipStreet1 || !row.shipCity || !row.shipState || !row.shipZip) {
      throw new Error('Shipping address is incomplete on the row');
    }

    const input: PrintfulOrderInput = {
      // Printful takes 32 characters at most: the uuid without its dashes.
      external_id: toPrintfulExternalId(fulfillmentId),
      shipping: 'STANDARD',
      recipient: {
        name: row.shipName || row.buyerName || 'Be A Number supporter',
        address1: row.shipStreet1,
        address2: row.shipStreet2 || undefined,
        city: row.shipCity,
        state_code: row.shipState,
        country_code: 'US',
        zip: row.shipZip,
        // No buyer email on purpose: Printful would send its own
        // shipping email. Ours goes out from the Printful webhook, so
        // the buyer hears only from Kevin.
      },
      items: [
        {
          external_id: 'piece-1',
          variant_id: variantId,
          quantity: 1,
          retail_price: product.price.toFixed(2),
          name: `Be A Number ${product.name} #${shirtNumber}`,
          // Front and back drawn for this size's print area (so the globe
          // prints the same size on every size), or the whole-piece files
          // for the mug, sticker and ornament.
          files: placementFiles(product, color.ink, row.size || '', shirtNumber),
        },
      ],
      retail_costs: { currency: 'USD', subtotal: product.price.toFixed(2) },
      packing_slip: {
        email: 'kevin@beanumber.org',
        // Garment, monthly opt-in and the gift note all change the slip: see orders-copy.ts.
        message: packingSlipMessage(pieceName(row.productId), {
          sponsoring: notesSayMonthly(row.notes),
          giftNote: giftNoteFromNotes(row.notes),
          giftFrom: row.buyerName,
          where: numberPlace(row.productId),
          sameNumberAs: sameNumberAsFromNotes(row.notes),
          reorder,
        }),
        logo_url: PACKING_SLIP_LOGO,
        store_name: 'Be A Number',
        custom_order_id: `#${shirtNumber}`,
      },
    };

    // A Stripe retry after a timeout can land here after Printful already
    // took the order but before the row saved its id. Look first, so the
    // retry picks up that order instead of placing a second one.
    const order = (await findOrderByExternalId(input.external_id)) ?? (await createOrder(input, printfulAutoConfirm()));

    await db
      .update(fulfillments)
      .set({
        printfulOrderId: String(order.id),
        printfulStatus: order.status,
        production: 'Printful',
        lastError: null,
        updatedAt: new Date(),
      })
      .where(eq(fulfillments.id, fulfillmentId));

    console.log(`[printful] order ${order.id} (${order.status}) for #${shirtNumber} ${product.id}/${color.name}/${row.size}`);
    return { ok: true, fulfillmentId, shirtNumber, printfulOrderId: String(order.id), status: order.status };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error('[printful] submit failed:', fulfillmentId, message.slice(0, 300));
    await db
      .update(fulfillments)
      .set({ printfulStatus: 'failed', lastError: message.slice(0, 1000), updatedAt: new Date() })
      .where(eq(fulfillments.id, fulfillmentId));
    await alertKevin(
      `[BAN] Printful order failed for ${row.buyerName || row.buyerEmail || 'a buyer'}`,
      `<p>A paid order for a Printful piece did not reach Printful. It is sitting in the admin Printful tab with a Retry button.</p>
       <p><strong>Buyer:</strong> ${esc(row.buyerName)} &lt;${esc(row.buyerEmail)}&gt;<br>
       <strong>Item:</strong> ${esc(row.productId)} / ${esc(row.shirtColor)} / ${esc(row.size)}<br>
       <strong>Error:</strong> <code>${esc(message.slice(0, 300))}</code></p>`
    );
    return { ok: false, fulfillmentId, error: message };
  }
}

function esc(s: string | null | undefined): string {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

async function alertKevin(subject: string, html: string): Promise<void> {
  try {
    await sendEmail({
      to: { email: process.env.KEVIN_ALERT_EMAIL || 'kevin@beanumber.org', name: 'Kevin' },
      subject,
      html,
    });
  } catch (e) {
    console.warn('[printful] alert email failed:', e instanceof Error ? e.message : e);
  }
}
