'use client';

/**
 * One pending-review card for the /admin/review queue.
 *
 * Renders the kid&rsquo;s photo + name, the Simon-edited timestamp, then
 * a diff block for each pending field showing Current → Proposed
 * with per-field Accept / Dismiss buttons. Approve-all at the top
 * fires the bulk action.
 *
 * All actions POST to /api/admin/roster/approve, then we refresh the
 * route so the queue updates with the kid removed.
 */

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Image from 'next/image';
import Link from 'next/link';
import type { PendingDraft } from '@/lib/admin/pending-draft';
import type { RosterKid } from '@/lib/admin/queries';

interface ReviewCardProps {
  kid: RosterKid;
  labels: Record<string, string>;
}

type FieldKey = keyof PendingDraft;

const FIELD_KEYS: FieldKey[] = [
  'profilePhotoUrl',
  'nameMeaning',
  'familyContext',
  'loves',
  'childQuote',
  'notes',
  'homeVillage',
  'teacherName',
  'teacherQuote',
];

export function ReviewCard({ kid, labels }: ReviewCardProps) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);

  const pending = FIELD_KEYS.filter(
    k => typeof kid.pendingDraft[k] === 'string'
  );
  const firstName = kid.displayName?.split(' ')[0] || `#${kid.shirtNumber}`;

  const doApprove = async (
    action: 'approveAll' | { field: FieldKey; decision: 'accept' | 'dismiss' }
  ) => {
    setBusy(typeof action === 'string' ? 'all' : `${action.field}-${action.decision}`);
    setError(null);
    setStatus(null);
    try {
      const res = await fetch('/api/admin/roster/approve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ shirtNumber: kid.shirtNumber, action }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Approval failed');

      // Stamp a success line BEFORE router.refresh() so the message
      // survives the re-render. router.refresh() refetches server data
      // but preserves React state in this client component.
      if (typeof action === 'string') {
        setStatus(`✓ Approved all of ${firstName}'s pending edits.`);
      } else {
        const label = labels[action.field] || action.field;
        const remainingCount = pending.length - 1;
        const verb = action.decision === 'accept' ? 'Approved' : 'Dismissed';
        setStatus(
          remainingCount > 0
            ? `✓ ${verb} ${firstName}'s ${label.toLowerCase()}. ${remainingCount} field${remainingCount === 1 ? '' : 's'} left.`
            : `✓ ${verb} ${firstName}'s ${label.toLowerCase()}. ${firstName} is done — clearing from queue…`
        );
      }
      router.refresh();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Something went wrong');
    } finally {
      setBusy(null);
    }
  };

  // The campus note is Kevin's to act on (a surname to correct, say),
  // then clear. Clearing it is the same save the kid editor does.
  const clearNote = async () => {
    setBusy('note');
    setError(null);
    setStatus(null);
    try {
      const res = await fetch('/api/admin/roster/save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          shirtNumber: kid.shirtNumber,
          fields: { intakeFromCampus: '' },
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Could not clear the note');
      setStatus(`✓ Cleared the note about ${firstName}.`);
      router.refresh();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Something went wrong');
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="bg-white border border-[#e8e0d4]">
      {/* Header */}
      <div className="flex flex-wrap items-center gap-4 p-5 border-b border-[#e8e0d4]">
        <div className="w-14 h-14 bg-[#f5f0e8] overflow-hidden relative flex-shrink-0">
          {kid.photoUrl ? (
            <Image
              src={kid.photoUrl}
              alt={kid.displayName}
              fill
              sizes="56px"
              className="object-cover"
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center text-xl opacity-30">
              👤
            </div>
          )}
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-xs font-bold uppercase tracking-wider text-[#D4A843]">
            #{kid.shirtNumber}
          </p>
          <p
            className="text-lg text-[#0d0d0d] leading-tight truncate"
            style={{ fontFamily: 'var(--font-lora), serif', fontWeight: 600 }}
          >
            {kid.displayName}
          </p>
          <p className="text-xs text-[#888] mt-0.5">
            {[
              pending.length > 0 &&
                `${pending.length} change${pending.length === 1 ? '' : 's'}`,
              kid.intakeNote && '1 note',
            ]
              .filter(Boolean)
              .join(', ')}
            {kid.lastEditedBySimon && ` · edited ${formatRelative(kid.lastEditedBySimon)}`}
          </p>
        </div>
        <div className="flex gap-2 w-full sm:w-auto">
          {pending.length > 1 && (
            <button
              type="button"
              onClick={() => doApprove('approveAll')}
              disabled={busy !== null}
              className="px-4 py-2 bg-[#D4A843] hover:bg-[#c49a3a] text-[#0d0d0d] text-xs font-bold uppercase tracking-wider transition-colors disabled:opacity-50"
            >
              {busy === 'all'
                ? 'Approving...'
                : `Approve all ${pending.length}`}
            </button>
          )}
          <Link
            href={`/admin/roster/${kid.shirtNumber}`}
            className="px-4 py-2 bg-white border border-[#0d0d0d] hover:bg-[#0d0d0d] hover:text-white text-[#0d0d0d] text-xs font-bold uppercase tracking-wider transition-colors text-center"
          >
            Open editor
          </Link>
        </div>
      </div>

      {/* Diff blocks */}
      <div className="divide-y divide-[#e8e0d4]">
        {kid.intakeNote && (
          <div className="p-5">
            <p className="text-xs font-bold uppercase tracking-wider text-[#0d0d0d] mb-3">
              Note from Simon
            </p>
            <p className="text-sm text-[#0d0d0d] leading-relaxed whitespace-pre-wrap bg-[#FFF8F0] border border-[#D4A843]/40 p-3 mb-2">
              {kid.intakeNote}
            </p>
            <p className="text-xs text-[#888] mb-4">
              Only you see this. Make any change it asks for in the editor
              first; clearing removes the note.
            </p>
            <button
              type="button"
              onClick={clearNote}
              disabled={busy !== null}
              className="px-3 py-2.5 bg-white border border-[#aaa] hover:border-[#0d0d0d] text-[#666] hover:text-[#0d0d0d] text-xs font-bold uppercase tracking-wider transition-colors disabled:opacity-50"
            >
              {busy === 'note' ? 'Clearing...' : 'Clear this note'}
            </button>
          </div>
        )}
        {pending.map(key => {
          const proposed = kid.pendingDraft[key] || '';
          if (key === 'profilePhotoUrl') {
            return (
              <div key={key} className="p-5">
                <p className="text-xs font-bold uppercase tracking-wider text-[#0d0d0d] mb-3">
                  {labels[key] || key}
                </p>
                <div className="grid grid-cols-2 gap-4 mb-3 max-w-md">
                  <PhotoSide label="On the site now" url={kid.photoUrl} name={firstName} />
                  <PhotoSide label="Simon sent" url={proposed} name={firstName} />
                </div>
                <p className="text-xs text-[#888] mb-4">
                  Approving makes it {firstName}&rsquo;s main photo on the site.
                  The old one stays with {firstName}&rsquo;s photos in the editor.
                </p>
                <DecisionButtons
                  what="photo"
                  field={key}
                  busy={busy}
                  onDecide={doApprove}
                />
              </div>
            );
          }
          const current = kid.publicValues[key] || '';
          return (
            <div key={key} className="p-5">
              <p className="text-xs font-bold uppercase tracking-wider text-[#0d0d0d] mb-3">
                {labels[key] || key}
              </p>
              <div className="grid md:grid-cols-2 gap-4 mb-4">
                <div>
                  <p className="text-[10px] uppercase tracking-wider text-[#888] mb-1">
                    Current
                  </p>
                  <p className="text-sm text-[#555] leading-relaxed whitespace-pre-wrap bg-[#fafafa] border border-[#eee] p-3 min-h-[60px]">
                    {current || (
                      <span className="text-[#aaa] italic">empty</span>
                    )}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] uppercase tracking-wider text-[#D4A843] mb-1">
                    Simon proposes
                  </p>
                  <p className="text-sm text-[#0d0d0d] leading-relaxed whitespace-pre-wrap bg-[#FFF8F0] border border-[#D4A843]/40 p-3 min-h-[60px]">
                    {proposed || (
                      <span className="text-[#aaa] italic">empty</span>
                    )}
                  </p>
                </div>
              </div>
              <DecisionButtons
                what={(labels[key] || key).toLowerCase()}
                field={key}
                busy={busy}
                onDecide={doApprove}
              />
            </div>
          );
        })}
        {status && (
          <div className="p-4 text-sm text-[#0d0d0d] bg-[#FFF8F0] border-t border-[#D4A843]/40">
            {status}
          </div>
        )}
        {error && (
          <div className="p-5 text-sm text-[#a85a3a] bg-[#fdf3ef]">
            {error}
          </div>
        )}
      </div>
    </div>
  );
}

function PhotoSide({ label, url, name }: { label: string; url: string | null; name: string }) {
  return (
    <div>
      <p className="text-[10px] uppercase tracking-wider text-[#888] mb-1">{label}</p>
      {url ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={url}
          alt={`${name}, ${label.toLowerCase()}`}
          className="w-full aspect-[4/5] object-cover bg-[#f5f0e8] border border-[#eee]"
        />
      ) : (
        <p className="w-full aspect-[4/5] bg-[#f5f0e8] text-sm text-[#888] flex items-center justify-center">
          No photo yet
        </p>
      )}
    </div>
  );
}

function DecisionButtons({
  what,
  field,
  busy,
  onDecide,
}: {
  what: string;
  field: FieldKey;
  busy: string | null;
  onDecide: (action: { field: FieldKey; decision: 'accept' | 'dismiss' }) => void;
}) {
  return (
    <div className="flex flex-wrap gap-2">
      <button
        type="button"
        onClick={() => onDecide({ field, decision: 'accept' })}
        disabled={busy !== null}
        className="px-3 py-2.5 bg-[#0d0d0d] hover:bg-[#333] text-white text-xs font-bold uppercase tracking-wider transition-colors disabled:opacity-50"
      >
        {busy === `${field}-accept` ? 'Approving...' : `Approve this ${what}`}
      </button>
      <button
        type="button"
        onClick={() => onDecide({ field, decision: 'dismiss' })}
        disabled={busy !== null}
        className="px-3 py-2.5 bg-white border border-[#aaa] hover:border-[#0d0d0d] text-[#666] hover:text-[#0d0d0d] text-xs font-bold uppercase tracking-wider transition-colors disabled:opacity-50"
      >
        {busy === `${field}-dismiss` ? 'Dismissing...' : 'Dismiss'}
      </button>
    </div>
  );
}

function formatRelative(iso: string): string {
  try {
    const d = new Date(iso);
    const now = new Date();
    const ms = now.getTime() - d.getTime();
    const mins = Math.floor(ms / (1000 * 60));
    if (mins < 60) return `${mins}m ago`;
    const hours = Math.floor(mins / 60);
    if (hours < 24) return `${hours}h ago`;
    const days = Math.floor(hours / 24);
    if (days < 7) return `${days}d ago`;
    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  } catch {
    return '';
  }
}
