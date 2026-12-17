/**
 * The "your shirt is being made" order confirmation, sent by the Stripe
 * webhook the moment a shirt order is paid.
 *
 * Printful orders (every piece in the order ships from Printful) get
 * Kevin's founder letter here, since the box carries no paper copy.
 * In-house orders keep the letter in the bag. The card and letter-sheet
 * steps ride in the shipped email (src/lib/printful/shipped-email.ts).
 */

import { heyName } from './greeting-name';

export interface ShirtConfirmationData {
  email: string;
  name: string;
  shirtName: string;
  shirtColor: string;
  shirtSize: string;
  amount: number;
  // True when buyer checked the "keep sponsoring after this shirt" box at
  // checkout. Adds a monthly-sponsorship-active block to the email.
  alreadySponsoring?: boolean;
  // Sponsor code to include when alreadySponsoring is true.
  sponsorCode?: string;
  // Memo §5 portal repeat: existing sponsor reordering with their known
  // number. Suppresses the reveal-instructions block; adds context that
  // their monthly is unchanged.
  isPortalRepeat?: boolean;
  shirtNumber?: number;
  childDisplayName?: string;
  // Every piece in the order prints at Printful and ships from there
  // (the seasonal pieces, and tees once TEES_VIA_PRINTFUL is on).
  // Swaps the "I'm screen-printing it by hand" lines and adds the
  // founder letter.
  printful?: boolean;
  // What the one piece is called in the copy: shirt, hoodie, long sleeve,
  // crewneck (pieceName). Defaults to shirt.
  piece?: string;
  // One line per piece ("Hoodie · Sport Grey · XL"). Replaces the single
  // name/color/size line; more than one makes the copy plural.
  lines?: string[];
  // How many pieces carry the $25 a month. Defaults to 1.
  monthlyCount?: number;
  // Where the one piece carries its number (numberPlace): "on the back"
  // unless it is the mug or the sticker.
  where?: string;
  // How many different numbers the order carries. Fewer than the pieces
  // when a sticker shares one (src/lib/shared-numbers.ts). Defaults to
  // one per piece.
  numbers?: number;
}

const GOLD = '#D4A843';

/**
 * Kevin's adult founder letter, as it reads on the paper in the bag.
 * `onItsWay` names what is coming: "The shirt", "The mug", or
 * "Everything" for a cart of several.
 */
const founderLetter = (onItsWay: string) => `
              <p style="color: ${GOLD}; font-weight: bold; font-size: 13px; letter-spacing: 0.1em; text-transform: uppercase; margin: 32px 0 14px;">A note from me while you wait</p>
              <div style="border-left: 3px solid ${GOLD}; padding: 2px 0 2px 18px; color: #444;">
                <p style="margin-top: 0;">Howdy!</p>
                <p>Somehow I started this thing about 16 years ago in my college dorm and never stopped.</p>
                <p>It took me all over the world and eventually I found myself in the post-war zone of Northern Uganda, by myself, living for free with immigrants. It was a profound experience. I started a bakery to help women escape prostitution, distributed micro-loans, and helped people start small businesses with the help of local leaders.</p>
                <p>My Ugandan friend, who experienced the bloody civil war first-hand, and I were able to purchase a rural 6 acre patch of land with no running water or electricity. Over time we have built up a growing campus, partnering with tribal leaders and elders. Our campus includes an elementary school with the capacity for 360 students, a medical facility, and a guest house (come visit!).</p>
                <p>${onItsWay} on its way to you is a product of many sleepless nights and failed experiments. Thank you for believing in doing good, human connection, and making the world a smaller, more peaceful place.</p>
                <p>Reach out anytime and I am so happy you&rsquo;re a Number.</p>
                <p>Welcome to the family.</p>
                <p style="margin-bottom: 0;">Ever,<br>Kevin Hershock<br><span style="color: #888;">Founder, Be A Number</span></p>
              </div>`;

export function shirtConfirmationEmail(orderData: ShirtConfirmationData, siteUrl: string): { subject: string; html: string } {
  const firstName = heyName(orderData.name);
  const multi = (orderData.lines?.length ?? 0) > 1;
  const piece = orderData.piece || 'shirt';
  // "your order" for a cart of several pieces, else the piece itself.
  const noun = multi ? 'order' : piece;
  const monthlies = Math.max(1, orderData.monthlyCount ?? 1);
  const where = orderData.where || 'on the back';
  // A sticker bought with another piece carries that piece's number:
  // several pieces, but one number and one kid, or fewer kids than pieces.
  const pieces = orderData.lines?.length ?? 1;
  const numbers = orderData.numbers ?? pieces;
  const oneNumber = multi && numbers === 1;
  const sharing = multi && numbers < pieces;

  // The reveal block is generic for first-time buyers. Portal repeats
  // (sponsor reorders) get a different block, since they already know
  // who their child is.
  const revealBlock = orderData.isPortalRepeat
    ? `
              <p>This one ships with <strong>#${orderData.shirtNumber || ''}</strong> ${orderData.printful ? 'printed' : 'pressed'} on the back, the same number you already know, connected to ${orderData.childDisplayName || 'your kid'}. Free shipping, no new sponsorship, same kid.</p>
    `
    : `
              ${oneNumber
                ? `<p>When they arrive, find the number on each one. They carry the same number, and that number belongs to a real child at the campus in Northern Uganda. Go to <a href="${siteUrl}" style="color: ${GOLD}; font-weight: bold;">beanumber.org</a>, enter your number, and meet them: their name, their face, their story.</p>
              <p>Your order supports school, meals, and medical care for the kids on that campus. The number is your way in.</p>`
                : multi && where !== 'on the back'
                ? `<p>When they arrive, find the number on each one. ${sharing ? 'A sticker carries the same number as the piece it came with' : 'Every piece has its own number'}, and every number belongs to a real child at the campus in Northern Uganda. Go to <a href="${siteUrl}" style="color: ${GOLD}; font-weight: bold;">beanumber.org</a>, enter each number, and meet them: their names, their faces, their stories.</p>
              <p>Your order supports school, meals, and medical care for the kids on that campus. The numbers are your way in.</p>`
                : multi
                ? `<p>When they arrive, look at the back of each one. Every piece has its own number ${orderData.printful ? 'printed' : 'pressed'} below the main design, and every number belongs to a real child at the campus in Northern Uganda. Go to <a href="${siteUrl}" style="color: ${GOLD}; font-weight: bold;">beanumber.org</a>, enter each number, and meet them: their names, their faces, their stories.</p>
              <p>Your order supports school, meals, and medical care for the kids on that campus. The numbers on the back are your way in.</p>`
                : where !== 'on the back'
                ? `<p>When it arrives, find the number ${where}. That number belongs to a real child at the campus in Northern Uganda. Go to <a href="${siteUrl}" style="color: ${GOLD}; font-weight: bold;">beanumber.org</a>, enter your number, and meet them: their name, their face, their story.</p>
              <p>Your order supports school, meals, and medical care for the kids on that campus. The number is your way in.</p>`
                : `<p>When it arrives, look at the back. There&rsquo;s a number ${orderData.printful ? 'printed' : 'pressed'} below the main design, and that number belongs to a real child at the campus in Northern Uganda. Go to <a href="${siteUrl}" style="color: ${GOLD}; font-weight: bold;">beanumber.org</a>, enter your number, and meet them: their name, their face, their story.</p>
              <p>Your order supports school, meals, and medical care for the kids on that campus. The number on the back is your way in.</p>`}
    `;

  // Monthly sponsorship "your monthly is active" block. Under the stockpile
  // model, the sponsor code + portal access aren't issued at checkout;
  // they activate after the shirt ships and the matched number is recorded.
  const sponsorBlock = orderData.alreadySponsoring
    ? `
              <hr style="border: none; border-top: 1px solid #e8e0d4; margin: 30px 0;">

              <p style="color: ${GOLD}; font-weight: bold; font-size: 13px; letter-spacing: 0.1em; text-transform: uppercase; margin-bottom: 8px;">Your monthly sponsorship is active</p>

              <p>You opted to keep sponsoring after this ${multi ? 'order' : piece}, so ${monthlies > 1 ? `$${25 * monthlies} ($25 for each of ${monthlies} kids)` : 'another $25'} will be charged each month going forward. It goes straight to school, meals, and medical care at the campus.</p>

              <p>When ${multi ? `they arrive, enter the numbers${where === 'on the back' ? ' on the back' : ''}` :`the ${piece} arrives, enter the number ${where}`} at <a href="${siteUrl}" style="color: ${GOLD}; font-weight: bold;">beanumber.org</a> and sign in with this email. Your sponsor view opens right there on the kid&rsquo;s page. That&rsquo;s where updates, photos, and letters live going forward.</p>

              <p>You can cancel anytime, no questions asked.</p>
    `
    : '';

  const subject = orderData.isPortalRepeat
    ? `Your reorder is being made (#${orderData.shirtNumber || ''}).`
    : orderData.alreadySponsoring
      ? `Your ${noun} is being made (and your sponsorship is active).`
      : `Your ${noun} is being made right now.`;

  const html = `
          <!DOCTYPE html>
          <html>
            <head>
              <meta charset="utf-8">
              <meta name="viewport" content="width=device-width, initial-scale=1.0">
            </head>
            <body style="font-family: Georgia, 'Times New Roman', serif; line-height: 1.7; color: #333; max-width: 560px; margin: 0 auto; padding: 30px 20px;">

              <p style="margin-top: 0;">Hey ${firstName},</p>

              ${orderData.printful && orderData.isPortalRepeat
                ? `<p>Your order is being printed right now. It ships straight from our print shop, usually within about a week, and I&rsquo;ll email you the tracking when it does.</p>`
                : orderData.printful
                ? multi
                  ? `<p>Your order is being printed right now. It ships straight from our print shop, usually within about a week. Each piece ships on its own, so you&rsquo;ll get a tracking email for each one. Those emails also have what to do when they arrive, including how to send ${oneNumber ? 'your kid the letter that comes with your order' : 'each kid the letter that comes with their piece'}.</p>`
                  : `<p>Your order is being printed right now. It ships straight from our print shop, usually within about a week, and I&rsquo;ll email you the tracking when it does. That email also has what to do when it arrives, including how to send your kid the letter that comes with it.</p>`
                : `<p>Your shirt is in the works. I&rsquo;m screen-printing it by hand, and I&rsquo;ll get it in the mail as soon as I can.</p>`}

              <p style="color: #999; font-size: 14px; margin-bottom: 4px;">Your order:</p>
              <p style="font-size: 15px; color: #555; margin-top: 0;">
                ${orderData.lines?.length ? orderData.lines.join('<br>') : `${orderData.shirtName} &nbsp;·&nbsp; ${orderData.shirtColor} &nbsp;·&nbsp; ${orderData.shirtSize}`}<br>
                <span style="color: #999;">$${orderData.amount.toFixed(2)}</span>
              </p>

              ${revealBlock}
              ${sponsorBlock}
              ${orderData.printful && !orderData.isPortalRepeat ? founderLetter(multi ? 'Everything' : `The ${piece}`) : ''}

              <hr style="border: none; border-top: 1px solid #e8e0d4; margin: 30px 0;">

              <p style="color: #666; font-size: 14px; line-height: 1.6;">You&rsquo;re part of the BAN community now, so once a month you&rsquo;ll get a short update straight from the campus: photos, progress, the small stuff. Unsubscribe anytime.</p>

              <p>Thanks for being part of this,<br>
              <strong>Kevin</strong></p>

              <hr style="border: none; border-top: 1px solid #e8e0d4; margin: 30px 0;">

              <p style="font-size: 12px; color: #999; line-height: 1.5;">
                Be A Number, International<br>
                <a href="https://www.beanumber.org" style="color: ${GOLD};">beanumber.org</a> &nbsp;·&nbsp;
                <a href="mailto:Kevin@beanumber.org" style="color: ${GOLD};">Kevin@beanumber.org</a>
              </p>
            </body>
          </html>
        `;

  return { subject, html };
}
