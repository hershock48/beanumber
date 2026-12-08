'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { track } from '@/lib/track';

const GOLD = '#B8902F';
const INK = '#1A1A2E';

function Mark({ size, color }: { size: number; color: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 92 92" aria-hidden="true">
      <rect x="19" y="0" width="16" height="16" rx="1" fill={color} />
      <rect x="57" y="0" width="16" height="16" rx="1" fill={color} />
      <rect x="0" y="19" width="16" height="16" rx="1" fill={color} />
      <rect x="76" y="19" width="16" height="16" rx="1" fill={color} />
      <path d="M 19 38 L 35 38 L 35 57 L 57 57 L 57 38 L 73 38 L 73 57 L 92 57 L 92 73 L 73 73 L 73 92 L 57 92 L 57 73 L 35 73 L 35 92 L 19 92 L 19 73 L 0 73 L 0 57 L 19 57 Z" fill={color} />
    </svg>
  );
}

const STEPS = [
  'Find the Number printed on your gift.',
  'Go to beanumber.org and type it in.',
  'Meet the kid it belongs to.',
];

/** A typed name, or a line to write on by hand when the box was left empty. */
function NameLine({ label, value }: { label: string; value: string }) {
  const name = value.trim();
  return (
    <div className="card-name">
      <span className="card-name-label">{label}</span>
      {name ? <span className="card-name-value">{name}</span> : <span className="card-name-rule" />}
    </div>
  );
}

export function GiftCard() {
  const [forName, setForName] = useState('');
  const [fromName, setFromName] = useState('');

  useEffect(() => {
    track('gift_card_view');
  }, []);

  const print = () => {
    track('gift_card_print');
    window.print();
  };

  return (
    <main className="card-screen">
      <style>{`
        @page { size: letter; margin: 0; }
        .card-screen { min-height: 100vh; background: #e9e6df; padding: 32px 16px 64px; font-family: var(--font-inter), system-ui, sans-serif; }
        .card-intro { max-width: 8.5in; margin: 0 auto 20px; color: #333; font-size: 15px; line-height: 1.6; }
        .card-intro h1 { font-family: var(--font-lora), Georgia, serif; font-size: 26px; margin: 0 0 6px; color: ${INK}; }
        .card-fields { display: flex; flex-wrap: wrap; gap: 12px; margin-top: 14px; }
        .card-fields label { display: flex; flex-direction: column; gap: 4px; font-size: 11px; font-weight: 700; letter-spacing: 0.18em; text-transform: uppercase; color: ${INK}; flex: 1 1 200px; }
        .card-fields input { border: 1px solid #b9b4aa; background: #fff; padding: 11px 12px; font-size: 16px; color: ${INK}; letter-spacing: 0; text-transform: none; font-weight: 400; }
        .card-fields input:focus { outline: 2px solid #D4A843; outline-offset: 1px; }
        .card-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 16px; margin-top: 14px; }
        .card-print { background: #D4A843; color: #0d0d0d; border: 0; padding: 13px 26px; font-weight: 700; letter-spacing: 0.05em; cursor: pointer; font-size: 14px; }
        .card-back { color: #333; font-size: 14px; text-decoration: underline; text-underline-offset: 3px; }
        .card-fit { max-width: 8.5in; margin: 0 auto; }
        .card-sheet { width: 8.5in; height: 11in; background: #FFFDF8; box-shadow: 0 2px 18px rgba(0,0,0,0.15); padding: 0.55in; box-sizing: border-box; color: ${INK}; }
        .card-frame { height: 100%; border: 1.5px solid ${GOLD}; outline: 1px solid ${GOLD}; outline-offset: 5px; box-sizing: border-box; padding: 0.7in 0.75in 0.55in; display: flex; flex-direction: column; align-items: center; text-align: center; }
        .card-brand { font-weight: 800; letter-spacing: 0.28em; font-size: 11pt; margin-top: 0.14in; }
        .card-name { display: flex; align-items: baseline; justify-content: center; gap: 0.14in; width: 100%; }
        .card-name-label { font-size: 8.5pt; font-weight: 700; letter-spacing: 0.24em; text-transform: uppercase; color: ${GOLD}; }
        .card-name-value { font-family: var(--font-lora), Georgia, serif; font-size: 19pt; font-weight: 600; }
        .card-name-rule { display: inline-block; width: 2.8in; border-bottom: 1px solid ${INK}; transform: translateY(-2px); }
        .card-headline { font-family: var(--font-lora), Georgia, serif; font-weight: 600; font-size: 40pt; line-height: 1.12; margin: 0.42in 0 0.3in; letter-spacing: -0.01em; }
        .card-body { font-size: 13pt; line-height: 1.6; max-width: 5.6in; color: #2b2b3a; }
        .card-steps { list-style: none; margin: 0.42in 0 0; padding: 0; width: 100%; max-width: 5.2in; text-align: left; }
        .card-steps li { display: flex; align-items: center; gap: 0.2in; padding: 0.13in 0; border-top: 1px solid #d8d2c4; font-size: 13pt; }
        .card-steps li:last-child { border-bottom: 1px solid #d8d2c4; }
        .card-step-n { flex: none; width: 0.36in; height: 0.36in; border-radius: 50%; background: ${INK}; color: #FFFDF8; font-weight: 700; font-size: 10.5pt; display: flex; align-items: center; justify-content: center; }
        .card-when { font-size: 8.5pt; font-weight: 700; letter-spacing: 0.24em; text-transform: uppercase; color: ${GOLD}; margin-top: 0.42in; }
        .card-foot { margin-top: auto; width: 100%; }
        .card-site { font-weight: 800; letter-spacing: 0.2em; font-size: 10.5pt; margin-top: 0.3in; }
        .card-legal { font-size: 7.5pt; color: #6b6b78; margin-top: 0.07in; }
        @media print {
          .card-screen { background: none; padding: 0; min-height: 0; }
          .no-print { display: none !important; }
          .card-fit { max-width: none; }
          .card-sheet { box-shadow: none; margin: 0; zoom: 1 !important; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
        }
        @media screen and (max-width: 900px) {
          .card-sheet { zoom: 0.42; }
        }
        @media screen and (min-width: 520px) and (max-width: 900px) {
          .card-sheet { zoom: 0.6; }
        }
      `}</style>

      <div className="card-intro no-print">
        <h1>A card to hand over</h1>
        <div>
          Your gift is printed to order, so it may still be on its way on the day. Print this and give it in the
          meantime. It does not show the Number. They find that out when the gift arrives.
        </div>
        <div className="card-fields">
          <label>
            For
            <input
              type="text"
              value={forName}
              onChange={e => setForName(e.target.value)}
              maxLength={40}
              autoComplete="off"
              placeholder="Their name"
            />
          </label>
          <label>
            From
            <input
              type="text"
              value={fromName}
              onChange={e => setFromName(e.target.value)}
              maxLength={40}
              autoComplete="off"
              placeholder="Your name"
            />
          </label>
        </div>
        <div className="card-actions">
          <button type="button" onClick={print} className="card-print">
            Print the card
          </button>
          <Link href="/shirts" className="card-back">
            Back to the shop
          </Link>
        </div>
        <div style={{ fontSize: 13, color: '#666', marginTop: 10 }}>
          Leave a name empty and the card prints a line to write on. The names stay on this device.
        </div>
      </div>

      <div className="card-fit">
        <div className="card-sheet">
          <div className="card-frame">
            <Mark size={46} color={GOLD} />
            <div className="card-brand">BE A NUMBER</div>

            <div style={{ marginTop: '0.5in', width: '100%' }}>
              <NameLine label="For" value={forName} />
            </div>

            <h2 className="card-headline">
              A Number is on
              <br />
              its way to you.
            </h2>

            <div className="card-body">
              Your gift is being printed now, and it carries a Number. That Number belongs to one real kid at our
              campus in Northern Uganda.
            </div>

            <div className="card-when">When it arrives</div>
            <ol className="card-steps" style={{ marginTop: '0.14in' }}>
              {STEPS.map((step, i) => (
                <li key={step}>
                  <span className="card-step-n">{i + 1}</span>
                  <span>{step}</span>
                </li>
              ))}
            </ol>

            <div className="card-foot">
              <NameLine label="From" value={fromName} />
              <div className="card-site">BEANUMBER.ORG</div>
              <div className="card-legal">Be A Number, International is a 501(c)(3) nonprofit.</div>
            </div>
          </div>
        </div>
      </div>
    </main>
  );
}
