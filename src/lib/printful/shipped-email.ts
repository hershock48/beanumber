/**
 * The "your shirt shipped" email for Printful orders.
 *
 * Printful boxes carry no inserts (Kevin, 2026-12-03: no pack-ins), so
 * this email carries what the in-house box does:
 *
 *   folded card     the kid is real, the number is theirs, go meet them;
 *                   what $25 a month brings; the 501(c)(3) line
 *   letter sheet    the included letter: what to write, photograph the
 *                   whole sheet, upload it on their page; a printable
 *                   copy at /letter
 *   youth letter    Kevin's note to the kid wearing it, on youth sizes
 *
 * The adult founder letter rides in the order confirmation instead
 * (src/lib/emails/shirt-confirmation.ts), so it lands while they wait.
 * The size sticker's job (open the bag to meet them) is step 1 here.
 *
 * It never names the number. The number is found on the shirt; the
 * reveal stays in the box.
 *
 * A reorder (another shirt with a number the buyer already holds) gets
 * a short version: tracking, and that it is the same number. No steps,
 * no letter, no ask.
 */

import { getProduct, numberPlaceOf } from '../products';
import { heyName } from '../greeting-name';

const SITE = 'https://www.beanumber.org';
const GOLD = '#D4A843';

function esc(s: string | null | undefined): string {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** What the buyer calls the piece: shirt, long sleeve, hoodie, crewneck, one-piece, tote, mug, ornament, sticker. */
export function pieceName(productId: string | null): string {
  const garment = productId ? getProduct(productId)?.garment : undefined;
  switch (garment) {
    case 'hoodie':
    case 'youth-hoodie':
      return 'hoodie';
    case 'long-sleeve':
      return 'long sleeve';
    case 'crewneck':
    case 'youth-crewneck':
      return 'crewneck';
    case 'baby-bodysuit':
      return 'one-piece';
    case 'tote':
    case 'mug':
    case 'ornament':
    case 'sticker':
      return garment;
    default:
      return 'shirt';
  }
}

/**
 * Where the number is, as the copy says it: "on the back" for clothes,
 * the tote and the ornament; "on the side" of the mug; "on it" for the
 * sticker, where it sits under the globe.
 */
export function numberPlace(productId: string | null): string {
  return numberPlaceOf(productId ? getProduct(productId) : null);
}

/** True for pieces someone wears. */
export function isWorn(productId: string | null): boolean {
  const garment = productId ? getProduct(productId)?.garment : undefined;
  return !(garment === 'tote' || garment === 'mug' || garment === 'ornament' || garment === 'sticker');
}

const label = (text: string) =>
  `<p style="color: ${GOLD}; font-weight: bold; font-size: 13px; letter-spacing: 0.1em; text-transform: uppercase; margin: 32px 0 14px;">${text}</p>`;

/** Kevin's youth founder letter, for the kid wearing a youth size. Says their piece: "your hoodie". */
const youthNote = (piece: string) => `
          ${label('For the kid wearing it')}
          <div style="border-left: 3px solid ${GOLD}; padding: 2px 0 2px 18px; color: #444;">
            <p style="margin-top: 0;">Hey there!</p>
            <p>I am so happy you have your ${piece}! I want you to know that the kid on the other end is very excited to meet you :)</p>
            <p>I started Be A Number almost 16 years ago (yes, I am old!) while I was in college, because I love kids.</p>
            <p>I guess I just wanted to write you (yes, you!) to tell you to keep dreaming. Never stop. Dreams come true. And with this ${piece} you&rsquo;re helping another kid&rsquo;s dream come true. Not only do they get to meet you (how cool!), but they also get to go to school too.</p>
            <p>From the bottom of my heart, thanks for caring&hellip; and have fun!</p>
            <p style="margin-bottom: 0;">Ever,<br>Mr. Kevin</p>
          </div>`;

export function shippedEmail(opts: {
  name: string | null;
  productId: string | null;
  size?: string | null;
  trackingUrl?: string;
  carrier?: string;
  /** The buyer started the $25 a month with this piece: thank, don't ask. */
  sponsoring?: boolean;
  /** A sticker carrying another piece's number: that piece ("hoodie"). Same kid, one letter. */
  sameNumberAs?: string | null;
  /** Another shirt with a number the buyer already holds: no reveal steps. */
  reorder?: boolean;
}): { subject: string; html: string } {
  const first = heyName(opts.name);
  const piece = pieceName(opts.productId);
  const where = numberPlace(opts.productId);
  const sponsoring = !!opts.sponsoring;
  const sameAs = opts.sameNumberAs || null;
  const youth = /^youth\b/i.test(opts.size || '');
  const track = opts.trackingUrl
    ? `<p style="margin: 24px 0;"><a href="${esc(opts.trackingUrl)}" style="display: inline-block; background: ${GOLD}; color: #0d0d0d; padding: 14px 28px; font-weight: bold; text-decoration: none; font-size: 14px; letter-spacing: 0.05em;">Track the package</a></p>`
    : '';
  const step = (n: number, title: string, body: string) =>
    `<tr><td style="vertical-align: top; padding: 0 14px 18px 0; color: ${GOLD}; font-size: 22px; font-weight: bold; line-height: 1.2;">${n}</td><td style="vertical-align: top; padding: 0 0 18px 0;"><strong style="color: #0d0d0d;">${title}</strong><br>${body}</td></tr>`;
  const link = (href: string, text: string) =>
    `<a href="${href}" style="color: ${GOLD}; font-weight: bold;">${text}</a>`;

  if (opts.reorder) {
    return {
      subject: `Your ${piece} shipped.`,
      html: `
        <div style="font-family: Georgia, 'Times New Roman', serif; line-height: 1.7; color: #333; max-width: 560px; margin: 0 auto; padding: 30px 20px;">
          <p style="margin-top: 0;">Hey ${esc(first)},</p>
          <p>Your ${piece} is on its way${opts.carrier ? ` with ${esc(opts.carrier)}` : ''}. It has your number ${where}, the same one you already hold, so it is the same kid.</p>
          ${track}
          <p>Is it for someone else? When they open it, they can go to ${link(SITE, 'beanumber.org')}, enter the number, and see who it belongs to.</p>
          ${youth ? youthNote(piece) : ''}
          <p style="margin-top: 28px;">Thanks for being part of this,<br><strong>Kevin</strong></p>
          <hr style="border: none; border-top: 1px solid #e8e0d4; margin: 30px 0;">
          <p style="font-size: 12px; color: #999; line-height: 1.6;">Be A Number, International is a US 501(c)(3) that funds school, meals, and medical care for kids in Northern Uganda. Every child has a Number. Every Number has a name.<br><a href="${SITE}" style="color: ${GOLD};">beanumber.org</a></p>
        </div>`,
    };
  }

  return {
    subject: `Your ${piece} shipped.`,
    html: `
        <div style="font-family: Georgia, 'Times New Roman', serif; line-height: 1.7; color: #333; max-width: 560px; margin: 0 auto; padding: 30px 20px;">
          <p style="margin-top: 0;">Hey ${esc(first)},</p>
          <p>Your ${piece} is on its way${opts.carrier ? ` with ${esc(opts.carrier)}` : ''}. There&rsquo;s a kid at our school in Northern Uganda waiting to meet you, and the number ${where} is theirs.</p>
          ${track}
          ${label('When it arrives')}
          <table role="presentation" cellpadding="0" cellspacing="0" style="border-collapse: collapse;">
            ${step(1, `Find the number ${where}.`, 'That number belongs to a real kid at our school.')}
            ${step(2, 'Meet them.', `Go to ${link(SITE, 'beanumber.org')}, enter the number, and you&rsquo;ll see who they are: their name, their face, their story.`)}
            ${step(3, 'Write to them.', `${sponsoring ? '' : sameAs ? `Your ${piece} carries the same number as your ${esc(sameAs)}, so it is the same kid. Your order comes with one letter to them and one letter back. ` : `Your ${piece} comes with one letter to them and one letter back. `}Ask them a question: what they love at school, what they eat for breakfast, what makes them laugh. Tell them about you: your family, your dog, what you did today. Draw a picture or glue in a photo. Any paper works, or ${link(`${SITE}/letter`, 'print our letter sheet')}.`)}
            ${step(4, 'Send it to them.', 'Take a photo of the whole page, lit well enough to read. On their page, sign in with your email and upload the photo. The rest is on us.')}
          </table>
          <p>Our team walks the letter to your kid and reads it aloud. Your kid writes back by hand, and we email you when their reply lands on their page.</p>
          ${sponsoring
            ? `<p style="font-style: italic; color: #0d0d0d; text-align: center; margin: 32px 0 12px; font-size: 17px; line-height: 1.5;">You&rsquo;re already sponsoring them.</p>
          <p style="text-align: center; color: #555; font-size: 15px; margin-top: 0;">Your $25 a month covers their school, meals, medical care, and mentorship. Write to them whenever you like, and their updates show up on their page.</p>`
            : `<p style="font-style: italic; color: #0d0d0d; text-align: center; margin: 32px 0 12px; font-size: 17px; line-height: 1.5;">The ${piece} is how you meet them.<br>$25 a month is how you stay.</p>
          <p style="text-align: center; color: #555; font-size: 15px; margin-top: 0;">Sponsors keep writing, see their handwritten replies, watch them grow up in monthly photos, and get their report card when school lets out. $25 a month covers school, meals, medical care, and mentorship.</p>`}
          <p style="color: #666; font-size: 14px; margin-top: 28px;">Is it a gift? Forward this email to whoever is opening it. The steps work the same for them.</p>
          ${youth ? youthNote(piece) : ''}
          <p style="margin-top: 28px;">Thanks for being part of this,<br><strong>Kevin</strong></p>
          <hr style="border: none; border-top: 1px solid #e8e0d4; margin: 30px 0;">
          <p style="font-size: 12px; color: #999; line-height: 1.6;">Be A Number, International is a US 501(c)(3) that funds school, meals, and medical care for kids in Northern Uganda. Every child has a Number. Every Number has a name.<br><a href="${SITE}" style="color: ${GOLD};">beanumber.org</a></p>
        </div>`,
  };
}
