'use client';

import { useState, useEffect } from 'react';

interface SponsorButtonProps {
  childRecordId: string;
  childId: string;
  childDisplayName: string;
  firstName: string;
  /** True when a shirt buyer has been matched to this number. Changes
   *  the button label from cold acquisition to warm retention framing. */
  shirtAssigned?: boolean;
  /** Memo §2 one-tap: the buyer's Stripe Customer ID (cus_...) when the
   *  page resolved a ban_buyer_session cookie tying THIS browser to a
   *  Donation that was matched to THIS child. When set, the sponsor
   *  checkout attaches the existing Customer and uses the saved payment
   *  method instead of forcing fresh card entry. */
  existingCustomerId?: string;
  /** Buyer email from the same Donation. Pre-fills the Stripe Checkout
   *  email field when the Customer attachment isn't available. */
  buyerEmail?: string;
  /** The kid page this button sits on. Sends them back here if they
   *  back out of paying, and lets the thank-you page link back. */
  pageNumber?: number;
}

export function SponsorButton({
  childRecordId,
  childId,
  childDisplayName,
  firstName,
  shirtAssigned,
  existingCustomerId,
  buyerEmail,
  pageNumber,
}: SponsorButtonProps) {
  const [loading, setLoading] = useState(false);

  // When the user clicks the button, we redirect to Stripe. If they hit
  // the browser back button, the page is restored from bfcache with
  // loading still set to true. Reset it on pageshow so the button works.
  useEffect(() => {
    const reset = (e: PageTransitionEvent) => {
      if (e.persisted) setLoading(false);
    };
    window.addEventListener('pageshow', reset);
    return () => window.removeEventListener('pageshow', reset);
  }, []);

  async function handleClick() {
    setLoading(true);
    try {
      const response = await fetch('/api/create-sponsor-checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          childRecordId,
          childId,
          childDisplayName,
          existingCustomerId,
          buyerEmail,
          ...(pageNumber ? { pageNumber } : {}),
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || 'Failed to start checkout');
      }
      if (data.url) {
        window.location.href = data.url;
      } else {
        throw new Error('No checkout URL returned');
      }
    } catch (err: any) {
      console.error('Sponsor checkout error:', err);
      alert(err.message || 'Something went wrong. Please try again.');
      setLoading(false);
    }
  }

  return (
    <button
      onClick={handleClick}
      disabled={loading}
      className="block w-full text-center bg-[#D4A843] text-[#0d0d0d] font-bold uppercase tracking-wider py-4 px-6 hover:bg-[#c49a3a] transition-colors disabled:opacity-60 disabled:cursor-not-allowed"
    >
      {loading
        ? 'Loading checkout…'
        : `Yes, stay with ${firstName} · $25/mo`}
    </button>
  );
}
