/**
 * Reading ids off Stripe invoices and subscriptions, whichever shape
 * Stripe sent (2026-12-09).
 *
 * Stripe moved these fields in its 2025 API versions. Our webhook
 * endpoint gets the new shape, and the webhook still read the old one,
 * so `invoice.subscription` was always empty: every monthly $25
 * renewal failed with "subscriptionId is required" and was never
 * written down (no renewal row in `donations` since at least
 * September). These read the new place first and the old one after.
 *
 *   subscription on an invoice   parent.subscription_details.subscription
 *                                (old: invoice.subscription)
 *   payment intent on an invoice payments.data[].payment.payment_intent,
 *                                only when Stripe includes the list
 *                                (old: invoice.payment_intent)
 *   period end on a subscription items.data[0].current_period_end
 *                                (old: subscription.current_period_end)
 */

type Loose = Record<string, any> | null | undefined;

/** A Stripe reference is either an id string or the expanded object. */
function idOf(ref: unknown, prefix: string): string {
  const id = typeof ref === 'string' ? ref : ref && typeof ref === 'object' ? (ref as { id?: unknown }).id : '';
  return typeof id === 'string' && id.startsWith(prefix) ? id : '';
}

/** The subscription an invoice was billed for, or '' when it has none. */
export function invoiceSubscriptionId(invoice: Loose): string {
  if (!invoice) return '';
  const lines: Loose[] = Array.isArray(invoice.lines?.data) ? invoice.lines.data : [];
  const candidates: unknown[] = [
    invoice.parent?.subscription_details?.subscription,
    invoice.subscription,
    ...lines.map(l => l?.parent?.subscription_item_details?.subscription),
    ...lines.map(l => l?.subscription),
  ];
  for (const c of candidates) {
    const id = idOf(c, 'sub_');
    if (id) return id;
  }
  return '';
}

/** The payment intent that paid an invoice, or undefined when Stripe did not send one. */
export function invoicePaymentIntentId(invoice: Loose): string | undefined {
  if (!invoice) return undefined;
  const old = idOf(invoice.payment_intent, 'pi_');
  if (old) return old;
  const payments: Loose[] = Array.isArray(invoice.payments?.data) ? invoice.payments.data : [];
  for (const p of payments) {
    const id = idOf(p?.payment?.payment_intent, 'pi_');
    if (id) return id;
  }
  return undefined;
}

/** When the subscription's current period ends, or null when Stripe did not say. */
export function subscriptionPeriodEnd(subscription: Loose): Date | null {
  if (!subscription) return null;
  const top = subscription.current_period_end;
  const item = subscription.items?.data?.[0]?.current_period_end;
  const sec = typeof item === 'number' && item > 0 ? item : typeof top === 'number' && top > 0 ? top : null;
  return sec === null ? null : new Date(sec * 1000);
}

/**
 * What the webhook hands processRecurringPaymentTool for a paid invoice.
 * Kept here, next to the readers, so the test drives the same mapping
 * the webhook uses (tests/stripe-invoice.test.ts).
 */
export function renewalInputFromInvoice(invoice: Record<string, any>) {
  return {
    invoiceId: typeof invoice.id === 'string' ? invoice.id : '',
    paymentIntentId: invoicePaymentIntentId(invoice),
    subscriptionId: invoiceSubscriptionId(invoice),
    customerId: (typeof invoice.customer === 'string' ? invoice.customer : invoice.customer?.id) || '',
    email: invoice.customer_email || '',
    name: invoice.customer_name || 'Supporter',
    amountCents: invoice.amount_paid || 0,
    currency: invoice.currency || 'usd',
    paymentDate: new Date((invoice.created || Date.now() / 1000) * 1000).toISOString(),
    billingReason: invoice.billing_reason || 'unknown',
  };
}
