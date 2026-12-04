/**
 * /number-check?t=<token> — "That's not my number", from the
 * Christmas 2026 holder email.
 *
 * The token proves which email the report comes from (it signs no one
 * in). The page shows the numbers we have on file for that email and
 * a short form; the answer goes to Kevin, who fixes the record by
 * hand. Nothing here changes a sponsorship: numbers are claimed by the
 * holder and corrected by Kevin, never assigned by the site.
 */
import type { Metadata } from 'next';
import { BANNavigation } from '@/components/BANNavigation';
import { BANFooter } from '@/components/BANFooter';
import { verifyNumberCheckToken } from '@/lib/recovery-tokens';
import { buildChristmasRecipients } from '@/lib/christmas-holder-email';
import { NumberCheckForm } from './NumberCheckForm';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Check your number',
  robots: { index: false, follow: false },
};

export default async function NumberCheckPage({
  searchParams,
}: {
  searchParams: Promise<{ t?: string }>;
}) {
  const { t } = await searchParams;
  const verified = verifyNumberCheckToken(t);

  let onFile: Array<{ number: number; firstName: string | null }> = [];
  if (verified) {
    try {
      const [me] = await buildChristmasRecipients(verified.email);
      onFile = (me?.kids ?? [])
        .filter(k => k.holds)
        .map(k => ({ number: k.number, firstName: k.firstName }));
    } catch {
      onFile = [];
    }
  }

  return (
    <div className="bg-[#FFF8F0] min-h-screen flex flex-col">
      <BANNavigation currentPath="/number-check" />
      <main className="flex-1 flex items-start justify-center px-4 py-8 md:py-16">
        <div className="w-full max-w-md">
          {verified ? (
            <NumberCheckForm token={t as string} onFile={onFile} />
          ) : (
            <div className="bg-white border border-[#e8e0d4] p-6 md:p-8">
              <h1 className="font-serif text-2xl text-[#0d0d0d] mb-3">This link has expired.</h1>
              <p className="text-[#555] leading-relaxed">
                Email{' '}
                <a href="mailto:Kevin@beanumber.org" className="underline text-[#0d0d0d]">
                  Kevin@beanumber.org
                </a>{' '}
                with the number on your shirt and we&rsquo;ll fix our records.
              </p>
            </div>
          )}
        </div>
      </main>
      <BANFooter />
    </div>
  );
}
