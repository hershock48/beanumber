'use client';

import { useState } from 'react';

const URL = 'https://www.beanumber.org/christmas';
const TEXT =
  "This Christmas, $30 buys a kid at Hope Bridge in Uganda a set of clothes and a pair of shoes. Most of them come from farming families who have to choose between food and clothes.";

// Phone share sheet where there is one; otherwise copies the link.
export function ShareChristmas() {
  const [copied, setCopied] = useState(false);

  async function share() {
    if (typeof navigator !== 'undefined' && navigator.share) {
      try {
        await navigator.share({ text: TEXT, url: URL });
        return;
      } catch {
        // Cancelled or unsupported; fall through to copying the link.
      }
    }
    try {
      await navigator.clipboard.writeText(URL);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      // Nothing more to try.
    }
  }

  return (
    <button
      type="button"
      onClick={share}
      className="border border-[#1a1208] text-[#1a1208] hover:bg-[#1a1208] hover:text-white px-6 py-3 text-xs font-bold uppercase tracking-wider transition-colors"
    >
      {copied ? 'Link copied' : 'Share this page'}
    </button>
  );
}
