/**
 * The "your shirt shipped" email for Printful orders.
 *
 * Printful boxes carry no insert cards (Kevin, 2026-12-03: no
 * pack-ins), so this email does the job of the card and the letter
 * sheet Kevin packs with in-house tees: find the number, meet the kid,
 * write the included letter. The packing slip in the box points here.
 *
 * It never names the number. The number is found on the shirt; the
 * reveal stays in the box.
 */

import { getProduct } from '../products';

const SITE = 'https://www.beanumber.org';
const GOLD = '#D4A843';

function esc(s: string | null | undefined): string {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** What the buyer calls the piece: shirt, long sleeve, hoodie. */
export function pieceName(productId: string | null): string {
  const garment = productId ? getProduct(productId)?.garment : undefined;
  if (garment === 'hoodie') return 'hoodie';
  if (garment === 'long-sleeve') return 'long sleeve';
  return 'shirt';
}

export function shippedEmail(opts: {
  name: string | null;
  productId: string | null;
  trackingUrl?: string;
  carrier?: string;
}): { subject: string; html: string } {
  const first = (opts.name || 'there').trim().split(/\s+/)[0] || 'there';
  const piece = pieceName(opts.productId);
  const track = opts.trackingUrl
    ? `<p style="margin: 24px 0;"><a href="${esc(opts.trackingUrl)}" style="display: inline-block; background: ${GOLD}; color: #0d0d0d; padding: 14px 28px; font-weight: bold; text-decoration: none; font-size: 14px; letter-spacing: 0.05em;">Track the package</a></p>`
    : '';
  const step = (n: number, title: string, body: string) =>
    `<tr><td style="vertical-align: top; padding: 0 14px 18px 0; color: ${GOLD}; font-size: 22px; font-weight: bold; line-height: 1.2;">${n}</td><td style="vertical-align: top; padding: 0 0 18px 0;"><strong style="color: #0d0d0d;">${title}</strong><br>${body}</td></tr>`;

  return {
    subject: `Your ${piece} shipped.`,
    html: `
        <div style="font-family: Georgia, 'Times New Roman', serif; line-height: 1.7; color: #333; max-width: 560px; margin: 0 auto; padding: 30px 20px;">
          <p style="margin-top: 0;">Hey ${esc(first)},</p>
          <p>Your ${piece} is on its way${opts.carrier ? ` with ${esc(opts.carrier)}` : ''}.</p>
          ${track}
          <p style="color: ${GOLD}; font-weight: bold; font-size: 13px; letter-spacing: 0.1em; text-transform: uppercase; margin: 32px 0 14px;">When it arrives</p>
          <table role="presentation" cellpadding="0" cellspacing="0" style="border-collapse: collapse;">
            ${step(1, 'Find the number on the back.', 'That number belongs to a real kid at our school in Northern Uganda.')}
            ${step(2, 'Meet them.', `Go to <a href="${SITE}" style="color: ${GOLD}; font-weight: bold;">beanumber.org</a>, enter the number, and you&rsquo;ll see who they are.`)}
            ${step(3, 'Write to them.', `Your ${piece} includes a letter to them and a letter back. Write on any paper: ask what they love at school, tell them about your family, draw a picture. Take a photo of the page, then on their page sign in with your email and upload it.`)}
          </table>
          <p>Our team walks the letter to your kid and reads it aloud. Your kid writes back by hand, and we email you when their reply lands on their page.</p>
          <p style="font-style: italic; color: #0d0d0d; text-align: center; margin: 28px 0;">The shirt is how you meet them.<br>$25 a month is how you stay.</p>
          <p style="color: #666; font-size: 14px;">Is it a gift? Forward this email to whoever is opening it. The steps work the same for them.</p>
          <p>Thanks for being part of this,<br><strong>Kevin</strong></p>
          <hr style="border: none; border-top: 1px solid #e8e0d4; margin: 30px 0;">
          <p style="font-size: 12px; color: #999; line-height: 1.5;">Be A Number, International<br><a href="${SITE}" style="color: ${GOLD};">beanumber.org</a></p>
        </div>`,
  };
}
