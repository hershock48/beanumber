/**
 * Two short emails from Kevin, kept apart from the database code so
 * tests can read them.
 *
 *   numberWatchEmail: someone asked to hear when the shirts reach a
 *   number. Sent once, when it is the next one up (or just passed).
 *
 *   abandonedCheckoutEmail: someone reached the Stripe checkout page,
 *   ticked "keep me updated", and left. Sent once, when the page
 *   expires. It never names a number: the one held for them has gone
 *   back in line, and the reveal stays in the box.
 */

const GOLD = '#D4A843';

function wrap(body: string): string {
  return `<!DOCTYPE html>
<html>
  <head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"></head>
  <body style="font-family: Georgia, 'Times New Roman', serif; line-height: 1.7; color: #333; max-width: 560px; margin: 0 auto; padding: 30px 20px;">
${body}
    <hr style="border: none; border-top: 1px solid #e8e0d4; margin: 30px 0;">
    <p style="font-size: 12px; color: #999; line-height: 1.5;">
      Be A Number, International<br>
      <a href="https://www.beanumber.org" style="color: ${GOLD};">beanumber.org</a> &nbsp;·&nbsp;
      <a href="mailto:Kevin@beanumber.org" style="color: ${GOLD};">Kevin@beanumber.org</a>
    </p>
  </body>
</html>`;
}

function button(href: string, label: string): string {
  return `<p style="margin: 28px 0;"><a href="${href}" style="background: ${GOLD}; color: #0d0d0d; padding: 14px 26px; font-family: Arial, sans-serif; font-weight: bold; font-size: 14px; letter-spacing: 0.05em; text-decoration: none; display: inline-block;">${label}</a></p>`;
}

const label = (n: number) => `#${String(n).padStart(4, '0')}`;

export function numberWatchEmail(n: number, nextUp: number, siteUrl: string): { subject: string; html: string } {
  const shirts = `${siteUrl}/shirts`;
  if (n === nextUp) {
    return {
      subject: `We're at ${label(n)}.`,
      html: wrap(`
    <p style="margin-top: 0;">Hey,</p>
    <p>You asked me to tell you when the shirts reached <strong>${label(n)}</strong>. It's the next number up. The next shirt ordered gets it, and the kid behind it gets met by whoever is wearing it.</p>
    <p>If you want it, now is the time. If someone orders first, it goes to them.</p>
    ${button(shirts, 'Get the next shirt')}
    <p>Thanks for watching for it,<br><strong>Kevin</strong></p>
    <p style="font-size: 13px; color: #999;">You're getting this once because you asked on the ${label(n)} page.</p>`),
    };
  }
  return {
    subject: `${label(n)} just went out.`,
    html: wrap(`
    <p style="margin-top: 0;">Hey,</p>
    <p>You asked me to tell you when the shirts reached <strong>${label(n)}</strong>. It just went out on someone's shirt, so the kid behind it has someone now.</p>
    <p>The next number up is <strong>${label(nextUp)}</strong>, and it has a kid waiting too.</p>
    ${button(shirts, 'Get the next shirt')}
    <p>Thanks for watching for it,<br><strong>Kevin</strong></p>
    <p style="font-size: 13px; color: #999;">You're getting this once because you asked on the ${label(n)} page.</p>`),
  };
}

/** `numbersHeld`: the checkout held numbers (metadata.held_numbers); only then is there a number to give back. */
export function abandonedCheckoutEmail(name: string | null | undefined, restoreUrl: string, numbersHeld = false): { subject: string; html: string } {
  const first = (name || '').trim().split(/\s+/)[0];
  return {
    subject: 'Your shirt is still in your cart.',
    html: wrap(`
    <p style="margin-top: 0;">Hey${first ? ` ${first}` : ''},</p>
    <p>You got to checkout and stopped. No problem. I saved your cart, so it's one click to pick up where you left off.</p>
    ${button(restoreUrl, 'Finish my order')}
    <p>Every shirt carries a number, and every number belongs to a real kid at our campus in Northern Uganda. When yours arrives, you enter it at beanumber.org and meet them.</p>
    ${numbersHeld ? "<p>The number that was held for you has gone back in line, so your shirt gets the next one up when you finish.</p>" : ''}
    <p>Thanks,<br><strong>Kevin</strong></p>
    <p style="font-size: 13px; color: #999;">You're getting this because you asked to hear from us at checkout. This is the only reminder I'll send about this cart.</p>`),
  };
}
