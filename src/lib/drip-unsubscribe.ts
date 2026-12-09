/**
 * Unsubscribe for the follow-up emails (/api/cron/drip), 2026-12-09.
 *
 * Until now these emails had no unsubscribe link, and the job never
 * looked at who had unsubscribed from our other emails. Three pieces,
 * kept free of the database so they can be tested on their own
 * (tests/drip-unsubscribe.test.ts):
 *
 *   - UNSUBSCRIBE_SLOT sits in the email footer when the email is
 *     written, and withUnsubscribeLink puts the recipient's own link
 *     there when it is sent.
 *   - unsubscribeHeaders is what lets Gmail and Outlook show their own
 *     Unsubscribe button (RFC 8058).
 *   - splitUnsubscribed takes anyone who has unsubscribed, from any of
 *     our emails, out of the run.
 *   - afterSend says where a person stands once today's email was tried.
 */

export const UNSUBSCRIBE_SLOT = '<!--unsubscribe-link-->';

const escAttr = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Put the recipient's unsubscribe link in the footer. An email with no slot gets the link before </body>. */
export function withUnsubscribeLink(html: string, unsubscribeUrl: string): string {
  const link = `<a href="${escAttr(unsubscribeUrl)}" style="color: #999;">Unsubscribe</a>`;
  if (html.includes(UNSUBSCRIBE_SLOT)) return html.split(UNSUBSCRIBE_SLOT).join(`<br>${link}`);
  const line = `<p style="font-size: 12px; color: #999; line-height: 1.5;">${link}</p>`;
  return html.includes('</body>') ? html.replace('</body>', () => `${line}</body>`) : `${html}${line}`;
}

/**
 * The web address only. A mailto: beside it would let a mail app
 * "unsubscribe" someone by emailing Kevin, which records nothing, and
 * the next email would still go.
 */
export function unsubscribeHeaders(unsubscribeUrl: string): Record<string, string> {
  return {
    'List-Unsubscribe': `<${unsubscribeUrl}>`,
    'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
  };
}

/** Who still gets a follow-up email, and who has unsubscribed. `unsubscribed` holds lowercased emails. */
export function splitUnsubscribed<T extends { email: string }>(
  due: T[],
  unsubscribed: Set<string>
): { send: T[]; skip: T[] } {
  const send: T[] = [];
  const skip: T[] = [];
  for (const d of due) (unsubscribed.has(d.email.trim().toLowerCase()) ? skip : send).push(d);
  return { send, skip };
}

/**
 * Where a person stands after today's email was tried. Sent: on to the
 * next one, `nextInDays` from now (null after the last). Not sent: the
 * same email, tomorrow. Setting tomorrow (instead of leaving the old
 * date) keeps someone whose email keeps failing from sitting at the
 * front of the queue ahead of everyone due after them.
 */
export function afterSend(
  sent: boolean,
  stage: number,
  maxStages: number,
  gapDays: number | undefined
): { stage: number; nextInDays: number | null } {
  if (!sent) return { stage, nextInDays: 1 };
  const next = stage + 1;
  return { stage: next, nextInDays: next < maxStages ? gapDays ?? 7 : null };
}
