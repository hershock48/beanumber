/**
 * Admin · Past donors. People who used to give and have stopped, and
 * when Kevin last reached out. The rules are in lib/admin/past-donors.ts.
 */
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { AdminShell } from '../../_components/AdminShell';
import { getAdminRole } from '@/lib/admin-session';
import { getPastDonors } from '@/lib/admin/past-donors-data';
import { PastDonorsClient } from './PastDonorsClient';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export default async function PastDonorsPage() {
  const role = (await getAdminRole()) || 'admin';
  if (role === 'simon') redirect('/admin/roster');

  const list = await getPastDonors();
  return (
    <AdminShell activeTab="home" role={role}>
      <div className="max-w-3xl mx-auto px-5 py-6 md:py-10">
        <Link href="/admin/donors" className="inline-flex items-center min-h-11 text-sm text-[#666] hover:text-[#0d0d0d] mb-3">
          ← All donors
        </Link>
        <h1
          className="text-3xl md:text-4xl text-[#0d0d0d] mb-2"
          style={{ fontFamily: 'var(--font-lora), serif', fontWeight: 600 }}
        >
          {list.stopped.length === 1 ? '1 person has stopped giving' : `${list.stopped.length} people have stopped giving`}
        </h1>
        <p className="text-[#666] text-sm mb-8">
          Donorbox gifts after May 30, 2026, checks, cash and most monthly payments before December 9,
          2026 aren&rsquo;t recorded here. If someone still gives another way, mark them and they come
          off the list.
        </p>
        <PastDonorsClient list={list} />
      </div>
    </AdminShell>
  );
}
