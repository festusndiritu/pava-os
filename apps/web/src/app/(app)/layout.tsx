'use client';

import { useEffect, useState } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import { LockKeyhole } from 'lucide-react';
import { useAuth } from '../../lib/auth-context';
import { moduleForPath } from '../../lib/constants';
import { Sidebar } from '../../components/shell/Sidebar';
import { BottomNav } from '../../components/shell/BottomNav';
import { NavSheet } from '../../components/shell/NavSheet';
import { Topbar } from '../../components/shell/Topbar';
import { IdleWarningDialog } from '../../components/shell/IdleWarningDialog';
import { rememberPath } from '../../lib/home-path';
import { PushSync } from '../../components/shell/PushSync';
import { LiveConnection } from '../../components/shell/LiveConnection';
import { usePersistedState } from '../../lib/use-persisted-state';
import { useMediaQuery } from '../../lib/use-media-query';

export default function AppLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const { user, loading, hasPermission, offlineSession } = useAuth();
  const [navOpen, setNavOpen] = useState(false);
  // null = never chosen: a narrow screen starts as the icon rail, a wide one expanded. Once the person
  // uses the toggle their choice is remembered.
  const [railChoice, setRailChoice] = usePersistedState<boolean | null>('pava:sidebar-collapsed', null);
  const wide = useMediaQuery('(min-width: 1280px)');
  const collapsed = railChoice ?? !wide;

  const isPos = pathname?.startsWith('/pos');

  // A navigation sheet left open across a route change (back button, a link inside it) would sit
  // over the new page.
  useEffect(() => {
    setNavOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!loading && !user) router.replace('/login');
  }, [loading, user, router]);

  // Remembered so the installed app reopens where you left off.
  useEffect(() => {
    if (user && pathname && !offlineSession) rememberPath(pathname);
  }, [user, pathname, offlineSession]);

  // With no connection to the server only the till (prices and walk-in sales) works.
  useEffect(() => {
    if (user && offlineSession && !pathname?.startsWith('/pos')) router.replace('/pos');
  }, [user, offlineSession, pathname, router]);

  // While the session loads, show the shell outline instead of a blank screen. A logged-out visitor
  // renders nothing — the effect above is already sending them to /login.
  if (loading) {
    return (
      <div className="flex min-h-screen" style={{ backgroundColor: 'var(--color-bg)' }} aria-busy="true" aria-label="Loading">
        <div className="hidden w-60 shrink-0 border-r md:block" style={{ backgroundColor: 'var(--color-surface)', borderColor: 'var(--color-border)' }} />
        <div className="flex-1 p-6">
          <div className="h-6 w-40 animate-pulse rounded" style={{ backgroundColor: 'var(--color-border)' }} />
        </div>
      </div>
    );
  }
  if (!user) return null;

  // The sidebar only ever links to what hasPermission() allows, but a typed URL, a stale bookmark,
  // or the browser's back/forward can still land the user on a page their nav never showed them.
  const requiredModule = moduleForPath(pathname ?? '');
  const allowed = !requiredModule || hasPermission(requiredModule);

  return (
    <div className="flex min-h-screen" style={{ backgroundColor: 'var(--color-bg)' }}>
      {/* Desktop and tablet: sidebar from `md` up, collapsible to an icon rail. */}
      {!isPos && (
        <aside
          className={`sticky top-0 hidden h-screen shrink-0 overflow-hidden border-r transition-[width] duration-150 motion-reduce:transition-none md:block ${collapsed ? 'w-16' : 'w-60'}`}
          style={{ backgroundColor: 'var(--color-surface)', borderColor: 'var(--color-border)' }}
        >
          <Sidebar collapsed={collapsed} onToggle={() => setRailChoice(!collapsed)} />
        </aside>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <Topbar onMenuClick={() => setNavOpen(true)} onExpandSidebar={!isPos && collapsed ? () => setRailChoice(false) : undefined} />
        <main className={`flex-1 ${isPos ? '' : 'max-md:pb-[calc(3.5rem+env(safe-area-inset-bottom,0px))]'}`}>
          {allowed ? (
            children
          ) : (
            <div className="flex min-h-[calc(100vh-64px)] items-center justify-center p-6">
              <div
                className="w-full max-w-md rounded-xl border p-8 text-center"
                style={{
                  backgroundColor: 'var(--color-surface)',
                  borderColor: 'var(--color-border)',
                  boxShadow: 'var(--shadow-card)',
                }}
              >
                <div
                  className="mx-auto mb-5 flex h-12 w-12 items-center justify-center rounded-full"
                  style={{
                    backgroundColor: 'var(--color-status-warnSoft)',
                    color: 'var(--color-status-warn)',
                  }}
                >
                  <LockKeyhole size={22} strokeWidth={1.8} />
                </div>

                <h1
                  className="text-lg font-semibold"
                  style={{ color: 'var(--color-ink-900)' }}
                >
                  Access restricted
                </h1>

                <p
                  className="mx-auto mt-2 max-w-sm text-sm leading-6"
                  style={{ color: 'var(--color-ink-600)' }}
                >
                  No access.
                </p>

                <button
                  type="button"
                  onClick={() => router.push('/dashboard')}
                  className="mt-6 rounded-md px-4 py-2 text-sm font-medium transition-opacity hover:opacity-90"
                  style={{
                    backgroundColor: 'var(--color-accent)',
                    color: '#FFFFFF',
                  }}
                >
                  Back to Dashboard
                </button>
              </div>
            </div>
          )}
        </main>
      </div>

      {!isPos && <BottomNav onMore={() => setNavOpen(true)} moreOpen={navOpen} />}
      {navOpen && <NavSheet onClose={() => setNavOpen(false)} />}

      <IdleWarningDialog />
      <PushSync />
      <LiveConnection />
    </div>
  );
}