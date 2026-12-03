/**
 * /letter: the printable letter sheet.
 *
 * In-house tees ship with a paper letter sheet ("A note to my kid").
 * Printful boxes carry no inserts, so the shipped email links here for
 * anyone who wants the same sheet. Any paper works; this is optional.
 * One US Letter page, writing side only. The steps live in the email
 * and on the kid's page.
 */

import type { Metadata } from 'next';
import PrintButton from './PrintButton';

export const metadata: Metadata = {
  title: 'A note to my kid | Be A Number',
  description: 'Print this sheet, write to your kid, take a photo, and upload it on their page at beanumber.org.',
  robots: { index: false, follow: false },
};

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

function Field({ label, grow = 1 }: { label: string; grow?: number }) {
  return (
    <div style={{ flex: grow, display: 'flex', flexDirection: 'column', gap: '0.06in' }}>
      <div style={{ height: '0.32in', borderBottom: `1px solid ${INK}` }} />
      <span style={{ fontSize: '7.5pt', letterSpacing: '0.18em', fontWeight: 700, color: INK }}>{label}</span>
    </div>
  );
}

export default function LetterSheetPage() {
  return (
    <main className="letter-screen">
      <style>{`
        @page { size: letter; margin: 0; }
        .letter-screen { min-height: 100vh; background: #e9e6df; padding: 32px 16px 64px; font-family: var(--font-inter), system-ui, sans-serif; }
        .letter-intro { max-width: 8.5in; margin: 0 auto 20px; color: #333; font-size: 15px; line-height: 1.6; }
        .letter-intro h1 { font-family: var(--font-lora), Georgia, serif; font-size: 24px; margin: 0 0 6px; color: ${INK}; }
        .print-button { margin-top: 12px; background: #D4A843; color: #0d0d0d; border: 0; padding: 12px 24px; font-weight: 700; letter-spacing: 0.05em; cursor: pointer; font-size: 14px; }
        .sheet { width: 8.5in; height: 11in; margin: 0 auto; background: #fff; box-shadow: 0 2px 18px rgba(0,0,0,0.15); padding: 0.6in 0.7in; box-sizing: border-box; display: flex; flex-direction: column; color: ${INK}; }
        @media print {
          .letter-screen { background: none; padding: 0; min-height: 0; }
          .no-print, .letter-intro { display: none !important; }
          .sheet { box-shadow: none; margin: 0; }
        }
        @media screen and (max-width: 900px) {
          .sheet { transform-origin: top left; zoom: 0.45; }
        }
      `}</style>

      <div className="letter-intro no-print">
        <h1>A note to your kid</h1>
        <div>
          Print this, or use any paper you have. Write to them, take a photo of the whole page, then go to their page at
          beanumber.org, sign in with your email, and upload it. Our team walks the letter to your kid and reads it aloud.
        </div>
        <PrintButton />
      </div>

      <div className="sheet">
        <header style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', borderBottom: `1.5px solid ${INK}`, paddingBottom: '0.18in' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.14in' }}>
            <Mark size={34} color={GOLD} />
            <div>
              <div style={{ fontWeight: 800, letterSpacing: '0.12em', fontSize: '15pt' }}>BE A NUMBER</div>
              <div style={{ fontStyle: 'italic', fontSize: '9pt', color: '#555' }}>beanumber.org</div>
            </div>
          </div>
          <div style={{ width: '1.55in', height: '1.55in', border: `1px solid ${INK}`, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '7.5pt', letterSpacing: '0.2em', fontWeight: 700 }}>
            PHOTO
          </div>
        </header>

        <div style={{ fontStyle: 'italic', fontSize: '11pt', color: '#444', margin: '0.2in 0 0.05in' }}>A note to my kid</div>
        <div style={{ display: 'flex', gap: '0.3in' }}>
          <Field label="TO" grow={1.2} />
          <Field label="FROM" grow={1.2} />
          <Field label="DATE" />
        </div>

        <div style={{ flex: 1, marginTop: '0.25in', backgroundImage: `repeating-linear-gradient(to bottom, transparent 0, transparent calc(0.42in - 1px), #b9b4aa calc(0.42in - 1px), #b9b4aa 0.42in)` }} />

        <div style={{ border: '1px dashed #9c968a', height: '1.35in', marginTop: '0.2in', display: 'flex', alignItems: 'flex-end', justifyContent: 'center', paddingBottom: '0.08in', fontSize: '7.5pt', color: '#777', letterSpacing: '0.12em' }}>
          DRAW SOMETHING, OR GLUE IN A PHOTO
        </div>

        <footer style={{ marginTop: '0.18in', fontSize: '8pt', color: '#555', textAlign: 'center' }}>
          Take a photo of the whole sheet. Upload it on your kid&rsquo;s page at beanumber.org. The rest is on us.
        </footer>
      </div>
    </main>
  );
}
