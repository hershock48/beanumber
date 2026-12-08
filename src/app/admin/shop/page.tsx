/**
 * /admin/shop: the shop counts (2026-12-07).
 *
 * How many people open the shop, add a piece, reach checkout and buy,
 * and what share take the $25 a month. Last 7 days next to last 30.
 * Under it, the home page: who opens it, who goes on to the shop and
 * from which button (counted since 2026-12-08).
 * Reads shop_events (src/lib/shop-funnel.ts). Until migration 0024 is
 * applied the table is missing and the page says so.
 *
 * Auth: middleware.ts guards /admin.
 */
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getAdminRole } from '@/lib/admin-session';
import { funnelLines, giftCardLines, homeLines, spotLines, type EventCounts, type FunnelLine, type SpotCount } from '@/lib/shop-funnel';
import { homeSpotsSince, shopCountsSince } from '@/lib/shop-funnel-query';
import { AdminShell } from '../_components/AdminShell';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

const DAY = 24 * 60 * 60 * 1000;

/** One table: a row per line, last 7 days next to last 30. */
function CountsTable({ first, week, month }: { first: string; week: FunnelLine[]; month: FunnelLine[] }) {
  return (
    <div className="bg-white border border-[#e8e0d4] overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-[#e8e0d4] text-left text-xs uppercase tracking-wider text-[#999]">
            <th className="px-4 py-3 font-bold">{first}</th>
            <th className="px-4 py-3 font-bold">Last 7 days</th>
            <th className="px-4 py-3 font-bold">Last 30 days</th>
          </tr>
        </thead>
        <tbody>
          {month.map(line => {
            const seven = week.find(w => w.label === line.label);
            return (
              <tr key={line.label} className="border-b border-[#f0ebe2] last:border-b-0 align-top">
                <td className="px-4 py-3 text-[#0d0d0d] font-semibold">{line.label}</td>
                {[seven, line].map((cell, at) => (
                  <td key={at} className="px-4 py-3">
                    <span className="text-[#0d0d0d] font-semibold">{cell?.value ?? '0'}</span>
                    {cell?.note && <span className="block text-xs text-[#777]">{cell.note}</span>}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export default async function AdminShopPage() {
  const role = await getAdminRole();
  if (role === 'simon') redirect('/admin/roster');

  let week: EventCounts | null = null;
  let month: EventCounts | null = null;
  let weekSpots: SpotCount[] = [];
  let monthSpots: SpotCount[] = [];
  try {
    [week, month, weekSpots, monthSpots] = await Promise.all([
      shopCountsSince(new Date(Date.now() - 7 * DAY)),
      shopCountsSince(new Date(Date.now() - 30 * DAY)),
      homeSpotsSince(new Date(Date.now() - 7 * DAY)),
      homeSpotsSince(new Date(Date.now() - 30 * DAY)),
    ]);
  } catch (err) {
    console.warn('[admin/shop] counts not read:', err instanceof Error ? err.message.slice(0, 120) : 'unknown error');
  }

  const weekLines = week ? funnelLines(week) : [];
  const monthLines = month ? funnelLines(month) : [];

  return (
    <AdminShell activeTab="home">
      <div className="max-w-3xl mx-auto px-5 py-8">
        <p className="text-xs font-bold uppercase tracking-[0.2em] text-[#D4A843] mb-2">Shop counts</p>
        <h1 className="text-2xl md:text-3xl text-[#0d0d0d] mb-2" style={{ fontFamily: 'var(--font-lora), serif', fontWeight: 600 }}>
          Who opens the shop, and who stays.
        </h1>
        <p className="text-sm text-[#666] mb-8">
          Each number is a count of different browsers, not page loads. No names, emails or addresses are kept.
        </p>

        {!week || !month ? (
          <div className="bg-white border border-[#e8e0d4] p-6">
            <p className="text-base text-[#0d0d0d] mb-2">Nothing has been counted yet.</p>
            <p className="text-sm text-[#666]">
              Counting starts once the shop_events table is added to the database
              (drizzle/0024_shop_events.sql). The shop works the same either way.
            </p>
          </div>
        ) : (
          <>
            <CountsTable first="Step" week={weekLines} month={monthLines} />

            <h2 className="text-xl text-[#0d0d0d] mt-10 mb-2" style={{ fontFamily: 'var(--font-lora), serif', fontWeight: 600 }}>
              The home page
            </h2>
            <p className="text-sm text-[#666] mb-4">
              Counted since December 8, 2026. Before that the home page kept no counts.
            </p>
            <CountsTable first="Step" week={homeLines(week)} month={homeLines(month)} />

            {monthSpots.length > 0 && (
              <>
                <p className="text-sm text-[#666] mt-6 mb-3">Which button on the home page sent them to the shop.</p>
                <CountsTable first="Button" week={spotLines(weekSpots)} month={spotLines(monthSpots)} />
              </>
            )}

            <h2 className="text-xl text-[#0d0d0d] mt-10 mb-2" style={{ fontFamily: 'var(--font-lora), serif', fontWeight: 600 }}>
              The gift card
            </h2>
            <p className="text-sm text-[#666] mb-4">
              The card a gift buyer prints to hand over while the piece is being made. The shop links to it once
              the Christmas cut-off has passed, and the order confirmation page links to it all year.
            </p>
            <CountsTable first="Step" week={giftCardLines(week)} month={giftCardLines(month)} />
          </>
        )}

        <p className="mt-8">
          <Link href="/admin" className="text-sm underline text-[#0d0d0d] hover:text-[#D4A843]">
            Back to admin home
          </Link>
        </p>
      </div>
    </AdminShell>
  );
}
