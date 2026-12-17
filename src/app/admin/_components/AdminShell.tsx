/**
 * Shared admin shell — header with logo (links to /admin home), tab
 * nav across all admin surfaces, and a sign-out button.
 *
 * Every admin sub-page wraps its content in <AdminShell>. The shell
 * gives Kevin a consistent way to navigate between admin surfaces
 * without leaving the admin context — the logo no longer dumps him
 * back to the public site, and every page knows about every other
 * admin page.
 *
 * Pass `activeTab` to highlight which page is currently selected.
 */
'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { Logo } from '@/components/Logo';

export type AdminTab =
  | 'home'
  | 'newsletter'
  | 'roster'
  | 'review'
  | 'campus-update'
  | 'sotm'
  | 'messages'
  // Legacy tabs — kept in the type so existing pages compile, but no
  // longer rendered in the nav. Pages still exist on direct URLs.
  | 'updates'
  | 'fulfillment'
  | 'sponsors'
  | 'retention';

const ALL_TABS: Array<{ id: AdminTab; label: string; href: string; visibleTo: Array<'admin' | 'simon'> }> = [
  { id: 'newsletter', label: 'Newsletter', href: '/admin/newsletter', visibleTo: ['admin'] },
  { id: 'roster', label: 'Roster', href: '/admin/roster', visibleTo: ['admin', 'simon'] },
  { id: 'review', label: 'Review queue', href: '/admin/review', visibleTo: ['admin'] },
  { id: 'sotm', label: 'Student of the month', href: '/admin/sotm', visibleTo: ['admin', 'simon'] },
  { id: 'messages', label: 'Penpal', href: '/admin/messages', visibleTo: ['admin', 'simon'] },
  { id: 'campus-update', label: 'Monthly update', href: '/admin/campus-update', visibleTo: ['simon'] },
  { id: 'fulfillment', label: 'Fulfillment', href: '/admin/fulfillment', visibleTo: ['admin'] },
];

export function AdminShell({
  activeTab,
  role = 'admin',
  children,
}: {
  activeTab: AdminTab;
  role?: 'admin' | 'simon';
  children: React.ReactNode;
}) {
  const router = useRouter();
  const [signingOut, setSigningOut] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const tabs = ALL_TABS.filter(t => t.visibleTo.includes(role));

  // Pending sponsor notes count for the red-dot indicator on the
  // "Penpal" tab. Fetched on mount + on window focus so that
  // when Kevin tabs back to the admin console from his inbox, the
  // count reflects reality. No aggressive polling — Kevin is one
  // user; this is the pragmatic amount of freshness.
  const [pendingNotes, setPendingNotes] = useState<number | null>(null);
  const refetchPendingNotes = useCallback(async () => {
    try {
      const r = await fetch('/api/admin/messages/pending-count', {
        cache: 'no-store',
      });
      if (!r.ok) return;
      const j = (await r.json()) as { count?: number };
      if (typeof j.count === 'number') setPendingNotes(j.count);
    } catch {
      // Silent — the badge is decorative, DB blips shouldn't nag.
    }
  }, []);
  useEffect(() => {
    refetchPendingNotes();
    const onVis = () => {
      if (document.visibilityState === 'visible') refetchPendingNotes();
    };
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('focus', refetchPendingNotes);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('focus', refetchPendingNotes);
    };
  }, [refetchPendingNotes]);

  async function signOut() {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await fetch('/api/admin/logout', { method: 'POST' });
    } catch {
      // ignore — we redirect either way
    }
    router.replace('/admin/login');
    router.refresh();
  }

  // Count of penpal notes still waiting, on the Penpal tab and on the
  // closed Menu button.
  const notesBadge =
    pendingNotes != null && pendingNotes > 0 ? (
      <span
        className="inline-flex items-center justify-center min-w-5 h-5 px-1.5 rounded-full bg-[#c0392b] text-white text-[11px] font-bold"
        aria-label={`${pendingNotes} penpal note${pendingNotes === 1 ? '' : 's'} waiting`}
      >
        {pendingNotes}
      </span>
    ) : null;

  // The desktop logo says "Admin" and goes home; the list spells it out.
  const menuItems: Array<{ id: AdminTab; label: string; href: string }> =
    role === 'admin' ? [{ id: 'home', label: 'Home', href: '/admin' }, ...tabs] : tabs;

  return (
    <div className="min-h-screen bg-[#FFF8F0]">
      <header className="bg-white border-b border-[#e8e0d4] sticky top-0 z-10">
        <div className="max-w-6xl mx-auto px-5 py-3 flex items-center justify-between gap-4">
          {/* Logo → admin home (or roster for Simon) */}
          <Link href={role === 'simon' ? '/admin/roster' : '/admin'} className="flex items-center gap-3 shrink-0">
            <Logo className="w-8 h-8 shrink-0" />
            <span className="text-xs font-bold uppercase tracking-[0.2em] text-[#D4A843]">
              {role === 'simon' ? 'Campus intake' : 'Admin'}
            </span>
          </Link>

          {/* Tab row, wide screens only. Below 1024px the six tabs don't
              fit: they ran off the left edge and couldn't be scrolled
              back, so smaller screens get the Menu button instead. */}
          <nav className="hidden lg:block flex-1" aria-label="Admin">
            <ul className="flex items-center gap-2 justify-center">
              {tabs.map(tab => {
                return (
                  <li key={tab.id}>
                    <Link
                      href={tab.href}
                      className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs uppercase tracking-wider whitespace-nowrap transition-colors ${
                        activeTab === tab.id
                          ? 'text-[#0d0d0d] font-bold border-b-2 border-[#D4A843]'
                          : 'text-[#888] hover:text-[#0d0d0d]'
                      }`}
                    >
                      <span>{tab.label}</span>
                      {tab.id === 'messages' && notesBadge}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </nav>

          {/* Sign-out */}
          <button
            type="button"
            onClick={signOut}
            disabled={signingOut}
            className="hidden lg:block text-xs uppercase tracking-wider text-[#888] hover:text-[#0d0d0d] transition-colors disabled:opacity-50 shrink-0"
          >
            {signingOut ? '…' : 'Sign out'}
          </button>

          <button
            type="button"
            onClick={() => setMenuOpen(open => !open)}
            aria-expanded={menuOpen}
            aria-controls="admin-menu"
            className="lg:hidden inline-flex items-center gap-2 min-h-11 px-4 border border-[#0d0d0d] text-sm font-bold text-[#0d0d0d]"
          >
            {menuOpen ? 'Close' : 'Menu'}
            {!menuOpen && notesBadge}
          </button>
        </div>

        {menuOpen && (
          <nav
            id="admin-menu"
            aria-label="Admin"
            className="lg:hidden border-t border-[#e8e0d4] bg-white max-h-[calc(100dvh-4.5rem)] overflow-y-auto"
          >
            <ul className="max-w-6xl mx-auto px-5 py-2">
              {menuItems.map(item => (
                <li key={item.id} className="border-b border-[#f0eadf]">
                  <Link
                    href={item.href}
                    onClick={() => setMenuOpen(false)}
                    aria-current={activeTab === item.id ? 'page' : undefined}
                    className={`flex items-center justify-between min-h-12 text-base text-[#0d0d0d] ${
                      activeTab === item.id ? 'font-bold' : ''
                    }`}
                  >
                    <span
                      className={
                        activeTab === item.id ? 'border-b-2 border-[#D4A843]' : ''
                      }
                    >
                      {item.label}
                    </span>
                    {item.id === 'messages' && notesBadge}
                  </Link>
                </li>
              ))}
              <li>
                <button
                  type="button"
                  onClick={signOut}
                  disabled={signingOut}
                  className="w-full min-h-12 text-left text-base text-[#666] disabled:opacity-50"
                >
                  {signingOut ? 'Signing out…' : 'Sign out'}
                </button>
              </li>
            </ul>
          </nav>
        )}
      </header>

      {children}
    </div>
  );
}
