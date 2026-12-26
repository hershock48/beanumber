/**
 * Admin · Numbers. Who holds a shirt number, and the fix when it's
 * wrong.
 *
 * /admin/numbers         recent number-check reports from the Christmas
 *                        email, each number linked
 * /admin/numbers?n=34    everyone tied to #34: claims, orders, the
 *                        roster's buyer, with "Release" on a wrong hold
 *
 * Every "Needs you" alert from /api/number-check links here. See
 * lib/number-status and /api/admin/numbers/release.
 */
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { AdminShell } from '../_components/AdminShell';
import { getAdminRole } from '@/lib/admin-session';
import {
  isBanInbox,
  isReleasable,
  lookupNumber,
  parseShirtNumbers,
  recentNumberReports,
} from '@/lib/number-status';
import { ReleaseButton } from './ReleaseButton';
import { findStayForNumber } from '@/lib/db/queries';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

function day(iso: string | null): string {
  if (!iso) return '';
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

export default async function NumbersPage({
  searchParams,
}: {
  searchParams: Promise<{ n?: string }>;
}) {
  const role = (await getAdminRole()) || 'admin';
  if (role === 'simon') redirect('/admin/roster');

  const { n: nParam } = await searchParams;
  const n = Number(nParam);
  const lookup = Number.isInteger(n) && n >= 1 ? await lookupNumber(n) : null;
  const reports = lookup ? [] : await recentNumberReports();

  // A hold that reads $0 can still be paid for: the Stay that came
  // with the shirt sits on a row with no kid on it
  // (src/lib/stay-for-number.ts). Those get the same stop as a $25 a
  // month row. The release route refuses them too.
  const stayPays = new Map<string, number>();
  if (lookup) {
    for (const h of lookup.holds) {
      if (!isReleasable(h) || h.status === 'Cancelled') continue;
      try {
        const stay = await findStayForNumber(h.email, lookup.number);
        if (stay) stayPays.set(h.sponsorshipId, Number(stay.monthlyAmount ?? 0));
      } catch {
        // The look is optional. The release route checks again.
      }
    }
  }

  return (
    <AdminShell activeTab="home" role={role}>
      <div className="max-w-3xl mx-auto px-5 py-6 md:py-10">
        <Link href="/admin" className="inline-flex items-center text-sm text-[#888] hover:text-[#0d0d0d] mb-6">
          ← Back to admin
        </Link>
        <p className="text-xs uppercase tracking-[0.2em] text-[#aaa] mb-1">Numbers</p>
        <h1 className="font-serif text-3xl text-[#0d0d0d] mb-6">Who holds a number</h1>

        <form method="get" className="flex gap-2 mb-8">
          <input
            name="n"
            type="text"
            inputMode="numeric"
            defaultValue={nParam || ''}
            placeholder="Shirt number"
            className="border border-[#e8e0d4] px-3 py-2 w-40 bg-white"
          />
          <button type="submit" className="bg-[#0d0d0d] text-white px-4 py-2 text-sm font-bold uppercase tracking-[0.08em]">
            Look up
          </button>
        </form>

        {lookup ? (
          <section className="bg-white border border-[#e8e0d4] p-5 md:p-6">
            <h2 className="font-serif text-2xl text-[#0d0d0d] mb-1">#{lookup.number}</h2>
            <p className="text-[#555] mb-5">
              {lookup.kidDisplayName ? (
                <>
                  Points to <strong>{lookup.kidDisplayName}</strong>.{' '}
                  <a href={`/children/${lookup.number}`} className="underline" target="_blank" rel="noreferrer">
                    Open the page
                  </a>
                </>
              ) : (
                <>No kid behind this number. It needs a batch before anyone can claim it.</>
              )}
              {lookup.reserved ? <> Held back for the auction, so every claim is refused.</> : null}
            </p>

            <h3 className="text-xs font-bold uppercase tracking-[0.15em] text-[#888] mb-2">Claimed by</h3>
            {lookup.holds.length === 0 ? (
              <p className="text-[#555] mb-5">Nobody. Whoever has the shirt can claim it on the kid&rsquo;s page.</p>
            ) : (
              <ul className="mb-5 divide-y divide-[#f0ebe3]">
                {lookup.holds.map(h => (
                  <li key={h.sponsorshipId} className="py-3 flex items-start justify-between gap-4">
                    <div>
                      <p className="font-bold text-[#0d0d0d]">{h.email}</p>
                      <p className="text-sm text-[#777]">
                        {h.name ? `${h.name} · ` : ''}
                        {h.status}
                        {h.monthlyAmount > 0 ? ` · $${h.monthlyAmount}/mo` : ''}
                        {stayPays.has(h.sponsorshipId) ? ` · pays $${stayPays.get(h.sponsorshipId)}/mo with the shirt` : ''}
                        {h.createdAt ? ` · since ${day(h.createdAt)}` : ''}
                      </p>
                      {!h.blocksClaim ? (
                        <p className="text-xs text-[#777] mt-1">
                          {h.status === 'Cancelled'
                            ? 'Cancelled. Doesn’t stop anyone claiming, but their email still lists the number.'
                            : isBanInbox(h.email)
                              ? 'BAN’s own inbox. Never stops a buyer claiming.'
                              : 'Points at this kid without the number. Doesn’t stop a claim, but their email lists the number.'}
                        </p>
                      ) : null}
                    </div>
                    {stayPays.has(h.sponsorshipId) ? (
                      <p className="text-xs text-[#777] max-w-[12rem] text-right">
                        Pays ${stayPays.get(h.sponsorshipId)} a month for this kid, on the monthly that came
                        with their shirt. Moving them changes who they sponsor, so do it by hand.
                      </p>
                    ) : isReleasable(h) ? (
                      <ReleaseButton sponsorshipId={h.sponsorshipId} number={lookup.number} email={h.email} />
                    ) : (
                      <p className="text-xs text-[#777] max-w-[12rem] text-right">
                        Pays ${h.monthlyAmount} a month for this kid. Moving them changes who they sponsor, so
                        do it by hand.
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            )}

            <h3 className="text-xs font-bold uppercase tracking-[0.15em] text-[#888] mb-2">Shirts sold with this number</h3>
            {lookup.orders.length === 0 ? (
              <p className="text-[#555] mb-5">None on record.</p>
            ) : (
              <ul className="mb-5 text-[#555]">
                {lookup.orders.map((o, i) => (
                  <li key={i}>
                    {o.name || 'Unknown'}
                    {o.email ? ` · ${o.email}` : ''}
                    {o.design ? ` · ${o.design}` : ''}
                    {o.orderDate ? ` · ${o.orderDate}` : ''}
                  </li>
                ))}
              </ul>
            )}

            {lookup.rosterBuyer ? (
              <>
                <h3 className="text-xs font-bold uppercase tracking-[0.15em] text-[#888] mb-2">Roster buyer</h3>
                <p className="text-[#555] mb-5">
                  {lookup.rosterBuyer.name || 'Unknown'}
                  {lookup.rosterBuyer.email ? ` · ${lookup.rosterBuyer.email}` : ''}
                </p>
              </>
            ) : null}

            <p className="text-sm text-[#777] border-t border-[#f0ebe3] pt-4">
              Releasing never deletes anyone. It frees the number so the person with the shirt can claim it
              themselves. Orders and the roster buyer are records of the sale; they don&rsquo;t stop a claim.
            </p>
          </section>
        ) : (
          <section>
            <h2 className="text-xs font-bold uppercase tracking-[0.15em] text-[#888] mb-3">
              Number checks from the Christmas email
            </h2>
            {reports.length === 0 ? (
              <p className="text-[#555]">None yet.</p>
            ) : (
              <ul className="space-y-3">
                {reports.map((r, i) => (
                  <li key={i} className="bg-white border border-[#e8e0d4] p-4">
                    <p className="text-sm text-[#777] mb-1">
                      {day(r.at)} · {r.email}
                    </p>
                    <p className="text-[#0d0d0d]">
                      On file: <strong>{r.onFile.length ? r.onFile.join(', ') : 'nothing'}</strong>
                      {' · '}They say: <strong>{r.reported}</strong>
                    </p>
                    {r.note ? <p className="text-sm text-[#555] mt-1">{r.note}</p> : null}
                    <p className="text-sm mt-2 flex flex-wrap gap-3">
                      {Array.from(
                        new Set([
                          ...parseShirtNumbers(r.reported),
                          ...r.onFile.flatMap(s => parseShirtNumbers(s)),
                        ])
                      ).map(num => (
                        <Link key={num} href={`/admin/numbers?n=${num}`} className="underline font-bold">
                          Open #{num}
                        </Link>
                      ))}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}
      </div>
    </AdminShell>
  );
}
