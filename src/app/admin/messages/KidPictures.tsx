'use client';

/**
 * Pictures of the kid that go with their reply. Used twice on the
 * penpal queue: in the form that records a reply, and on a reply that is
 * already on file (Simon often gets the picture after the letter).
 *
 * `onChange` gets the whole new list and returns an error to show, or
 * null when it went through.
 */

import { useRef, useState } from 'react';
import { compressImageIfNeeded } from '@/lib/client/compress-image';
import { MAX_KID_PICTURES } from '@/lib/kid-pictures';

export function KidPictures({
  messageId,
  firstName,
  pictures,
  onChange,
  onBusy,
  disabled = false,
  confirmRemove = false,
}: {
  messageId: string;
  firstName: string;
  pictures: string[];
  onChange: (next: string[]) => Promise<string | null>;
  onBusy?: (busy: boolean) => void;
  disabled?: boolean;
  confirmRemove?: boolean;
}) {
  const [working, setWorking] = useState<'adding' | 'removing' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  async function run(kind: 'adding' | 'removing', work: () => Promise<string | null>) {
    setWorking(kind);
    setError(null);
    onBusy?.(true);
    try {
      setError(await work());
    } catch {
      setError('The connection dropped. Try again.');
    } finally {
      setWorking(null);
      onBusy?.(false);
    }
  }

  function add(file: File) {
    return run('adding', async () => {
      const small = await compressImageIfNeeded(file);
      const res = await fetch(`/api/admin/messages/${messageId}/kid-picture`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ dataBase64: await toBase64(small) }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.publicUrl) {
        return (
          data.error ||
          (res.status === 413
            ? 'That picture is too big. Take a screenshot of it and add that.'
            : 'The picture did not upload. Try again.')
        );
      }
      return onChange([...pictures, data.publicUrl]);
    });
  }

  function remove(url: string) {
    if (confirmRemove && !confirm(`Remove this picture of ${firstName}? The sponsor won't see it anymore.`)) {
      return;
    }
    return run('removing', () => onChange(pictures.filter(p => p !== url)));
  }

  const off = disabled || working !== null;

  return (
    <div>
      {pictures.length > 0 && (
        <ul className="flex flex-wrap gap-3 mb-2">
          {pictures.map((url, i) => (
            <li key={url}>
              <a href={url} target="_blank" rel="noopener noreferrer" className="block">
                <img
                  src={url}
                  alt={`${firstName}, picture ${i + 1}`}
                  className="block h-36 w-auto max-w-full border border-[#e8e0d4] bg-white"
                />
              </a>
              <button
                type="button"
                onClick={() => void remove(url)}
                disabled={off}
                className="min-h-[44px] text-xs font-bold uppercase tracking-[0.1em] text-[#666] hover:text-[#c0392b] disabled:opacity-50"
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}
      <input
        ref={input}
        type="file"
        accept="image/*"
        className="hidden"
        tabIndex={-1}
        aria-label={`Choose a picture of ${firstName}`}
        onChange={e => {
          const file = e.currentTarget.files?.[0];
          e.currentTarget.value = '';
          if (file) void add(file);
        }}
      />
      {pictures.length < MAX_KID_PICTURES && (
        <button
          type="button"
          onClick={() => input.current?.click()}
          disabled={off}
          className="min-h-[44px] bg-white border border-[#0d0d0d] hover:bg-[#0d0d0d] hover:text-white text-[#0d0d0d] px-4 py-2 text-xs font-bold uppercase tracking-wider transition-colors disabled:opacity-50"
        >
          {working === 'adding'
            ? 'Uploading…'
            : pictures.length === 0
              ? `Add a picture of ${firstName}`
              : 'Add another picture'}
        </button>
      )}
      {error && (
        <p role="alert" className="text-sm text-[#c0392b] mt-2 leading-relaxed">
          {error}
        </p>
      )}
    </div>
  );
}

function toBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
    reader.onerror = () => reject(new Error('Could not read file'));
    reader.readAsDataURL(file);
  });
}
