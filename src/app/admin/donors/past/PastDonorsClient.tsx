'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { formatDay } from '@/lib/admin/format-day';
import type { PastDonor, PastDonorList, StoppedReason } from '@/lib/admin/past-donors';

const SECTIONS: Array<{ reason: StoppedReason; title: string }> = [
  { reason: 'monthly', title: 'Cancelled their $25 a month' },
  { reason: 'regular', title: 'Gave six times or more, nothing in six months' },
  { reason: 'year', title: 'No gift in a year' },
];

const CHANNELS = [
  { value: 'email', label: 'Email' },
  { value: 'phone', label: 'Phone' },
  { value: 'text', label: 'Text' },
  { value: 'event', label: 'In person' },
  { value: 'other', label: 'Other' },
];

const quietButton =
  'min-h-11 px-3 text-sm text-[#555] underline underline-offset-2 hover:text-[#0d0d0d] disabled:opacity-50';

export function PastDonorsClient({ list }: { list: PastDonorList }) {
  if (list.stopped.length + list.elsewhere.length + list.notReachingOut.length === 0) {
    return <p className="text-sm text-[#666]">Everyone who has given is still giving.</p>;
  }
  return (
    <div className="space-y-10">
      {SECTIONS.map(({ reason, title }) => {
        const people = list.stopped.filter(p => p.reason === reason);
        if (people.length === 0) return null;
        return (
          <section key={reason}>
            <h2 className="text-base font-semibold text-[#0d0d0d] mb-3">
              {title} <span className="text-[#666] font-normal">({people.length})</span>
            </h2>
            <ul className="space-y-2">
              {people.map(p => (
                <Row key={p.id} person={p} />
              ))}
            </ul>
          </section>
        );
      })}
      <OffList title="Give monthly elsewhere" people={list.elsewhere} />
      <OffList title="Not reaching out" people={list.notReachingOut} />
    </div>
  );
}

async function post(url: string, body: unknown) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error('That didn’t save. Try again.');
}

function useSave() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function save(url: string, body: unknown): Promise<boolean> {
    if (busy) return false;
    setBusy(true);
    setError(null);
    try {
      await post(url, body);
      router.refresh();
      return true;
    } catch {
      setError('That didn’t save. Try again.');
      return false;
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, save };
}

function Summary({ person }: { person: PastDonor }) {
  return (
    <>
      <div className="flex items-baseline justify-between gap-3">
        <Link
          href={`/admin/donor/${person.id}`}
          className="py-2 text-base font-semibold text-[#0d0d0d] hover:underline min-w-0 break-words"
        >
          {person.name}
        </Link>
        <span className="text-sm font-semibold text-[#0d0d0d] tabular-nums flex-shrink-0">
          ${person.lifetimeGiving.toLocaleString('en-US', { maximumFractionDigits: 0 })}
        </span>
      </div>
      <p className="text-sm text-[#666]">
        {person.giftCount > 0 && `${person.giftCount} gift${person.giftCount === 1 ? '' : 's'}, `}
        {person.giftCount > 0 ? 'last' : 'Last gift'} {formatDay(person.lastGift, { year: 'always' })}
      </p>
    </>
  );
}

function Row({ person }: { person: PastDonor }) {
  const { busy, error, save } = useSave();
  const [open, setOpen] = useState<'contact' | 'off' | null>(null);
  const [channel, setChannel] = useState('email');
  const [note, setNote] = useState('');

  const mark = (value: 'elsewhere' | 'off') =>
    save(`/api/admin/donor/${person.id}/outreach`, { mark: value, ids: person.ids });

  return (
    <li className="border border-[#e8e0d4] bg-white px-4 py-2">
      <Summary person={person} />
      <p className={`text-sm mt-1 break-words ${person.lastContact ? 'text-[#2f6b3a]' : 'text-[#666]'}`}>
        {person.lastContact
          ? `${formatDay(person.lastContact.at, { year: 'always' })}: ${person.lastContact.line}`
          : 'No contact noted'}
      </p>
      <div className="flex flex-wrap -mx-3 mt-1">
        <button
          type="button"
          className={quietButton}
          aria-expanded={open === 'contact'}
          onClick={() => setOpen(open === 'contact' ? null : 'contact')}
          disabled={busy}
        >
          I reached out
        </button>
        <button
          type="button"
          className={quietButton}
          aria-expanded={open === 'off'}
          onClick={() => setOpen(open === 'off' ? null : 'off')}
          disabled={busy}
        >
          Take off this list
        </button>
      </div>

      {open === 'contact' && (
        <form
          className="border-t border-[#e8e0d4] mt-1 py-3 space-y-3"
          onSubmit={async e => {
            e.preventDefault();
            const saved = await save(`/api/admin/donor/${person.id}/interaction`, {
              direction: 'outbound',
              channel,
              subject: note.trim() || undefined,
            });
            if (saved) {
              setNote('');
              setOpen(null);
            }
          }}
        >
          <label className="block text-sm text-[#555]">
            How
            <select
              value={channel}
              onChange={e => setChannel(e.target.value)}
              className="block w-full min-h-11 mt-1 px-2 text-base bg-white border border-[#cfc5b5]"
            >
              {CHANNELS.map(c => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </select>
          </label>
          <label className="block text-sm text-[#555]">
            What you said (optional)
            <input
              value={note}
              onChange={e => setNote(e.target.value)}
              maxLength={240}
              className="block w-full min-h-11 mt-1 px-2 text-base bg-white border border-[#cfc5b5]"
            />
          </label>
          <button
            type="submit"
            disabled={busy}
            className="min-h-11 px-5 bg-[#D4A843] text-[#0d0d0d] text-sm font-bold hover:bg-[#c49a3a] disabled:opacity-50"
          >
            {busy ? 'Saving…' : 'Save'}
          </button>
        </form>
      )}

      {open === 'off' && (
        <div className="border-t border-[#e8e0d4] mt-1 flex flex-wrap -mx-3 py-1">
          <button type="button" className={quietButton} disabled={busy} onClick={() => mark('elsewhere')}>
            They give monthly elsewhere
          </button>
          <button type="button" className={quietButton} disabled={busy} onClick={() => mark('off')}>
            Don&rsquo;t reach out
          </button>
        </div>
      )}
      {error && (
        <p role="alert" className="text-sm text-red-700 pb-2">
          {error}
        </p>
      )}
    </li>
  );
}

function OffList({ title, people }: { title: string; people: PastDonor[] }) {
  if (people.length === 0) return null;
  return (
    <details>
      <summary className="min-h-11 flex items-center cursor-pointer text-base font-semibold text-[#0d0d0d]">
        {title} ({people.length})
      </summary>
      <ul className="space-y-2 mt-2">
        {people.map(p => (
          <OffRow key={p.id} person={p} />
        ))}
      </ul>
    </details>
  );
}

function OffRow({ person }: { person: PastDonor }) {
  const { busy, error, save } = useSave();
  return (
    <li className="border border-[#e8e0d4] bg-white px-4 py-2">
      <Summary person={person} />
      <button
        type="button"
        className={`${quietButton} -ml-3`}
        disabled={busy}
        onClick={() => save(`/api/admin/donor/${person.id}/outreach`, { mark: 'back', ids: person.ids })}
      >
        {busy ? 'Saving…' : 'Undo this mark'}
      </button>
      {error && (
        <p role="alert" className="text-sm text-red-700 pb-2">
          {error}
        </p>
      )}
    </li>
  );
}
