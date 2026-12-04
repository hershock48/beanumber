'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';

export function ReleaseButton({
  sponsorshipId,
  number,
  email,
}: {
  sponsorshipId: string;
  number: number;
  email: string;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function release() {
    if (
      !window.confirm(
        `Release #${number} from ${email}?\n\nTheir account stays. They just won't hold #${number} anymore, and whoever has the shirt can claim it.`
      )
    ) {
      return;
    }
    setBusy(true);
    setError('');
    try {
      const res = await fetch('/api/admin/numbers/release', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sponsorshipId, number }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data?.error || 'That didn’t work. Try again.');
        setBusy(false);
        return;
      }
      router.refresh();
    } catch {
      setError('That didn’t work. Try again.');
      setBusy(false);
    }
  }

  return (
    <div>
      <button
        type="button"
        onClick={release}
        disabled={busy}
        className="border border-[#0d0d0d] px-3 py-1.5 text-xs font-bold uppercase tracking-[0.08em] text-[#0d0d0d] hover:bg-[#0d0d0d] hover:text-white disabled:opacity-50"
      >
        {busy ? 'Releasing…' : `Release #${number}`}
      </button>
      {error ? <p className="text-xs text-[#9b2c2c] mt-1">{error}</p> : null}
    </div>
  );
}
