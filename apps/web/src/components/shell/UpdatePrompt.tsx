'use client';

import { useCallback, useEffect, useState } from 'react';
import { BUILD_ID } from '../../lib/build-id';
import { fetchServerBuild, isNewBuild, saleInProgress } from '../../lib/update-check';

const CHECK_EVERY_MS = 5 * 60_000; // slow timer; focus and reconnecting check straight away
const MIN_GAP_MS = 15_000; // focus, visibility and online often fire together
const SNOOZE_MS = 30 * 60_000; // after "Later"
const WATCH_MS = 3_000; // while an update waits: is a sale still open?

/**
 * Tells the person a newer build is deployed. It only ever asks: it never reloads by itself, and it holds back
 * while a sale is being rung up or waiting to send, so the person picks the moment.
 */
export function UpdatePrompt() {
  const [pending, setPending] = useState(false);
  const [busy, setBusy] = useState(false);
  const [snoozedUntil, setSnoozedUntil] = useState(0);
  const [now, setNow] = useState(0);

  const check = useCallback(async (lastCheck: { at: number }) => {
    if (BUILD_ID === 'dev') return;
    if (document.visibilityState === 'hidden' || navigator.onLine === false) return;
    if (Date.now() - lastCheck.at < MIN_GAP_MS) return;
    lastCheck.at = Date.now();
    const server = await fetchServerBuild();
    if (server !== null) setPending(isNewBuild(server));
  }, []);

  useEffect(() => {
    if (BUILD_ID === 'dev') return;
    const last = { at: 0 };
    const run = () => void check(last);
    run();
    const timer = window.setInterval(run, CHECK_EVERY_MS);
    window.addEventListener('focus', run);
    window.addEventListener('online', run);
    document.addEventListener('visibilitychange', run);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', run);
      window.removeEventListener('online', run);
      document.removeEventListener('visibilitychange', run);
    };
  }, [check]);

  // Only while an update is waiting: keep an eye on whether a sale is open, and on the snooze running out.
  useEffect(() => {
    if (!pending) return;
    const tick = () => {
      setBusy(saleInProgress());
      setNow(Date.now());
    };
    tick();
    const t = window.setInterval(tick, WATCH_MS);
    return () => window.clearInterval(t);
  }, [pending]);

  if (!pending || busy || now < snoozedUntil) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed left-1/2 z-[70] flex w-[min(92vw,26rem)] -translate-x-1/2 items-center gap-3 rounded-lg border p-3 shadow-lg"
      style={{
        top: 'calc(0.75rem + env(safe-area-inset-top, 0px))',
        backgroundColor: 'var(--color-surface)',
        borderColor: 'var(--color-border)',
        color: 'var(--color-ink-900)',
      }}
    >
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold">New version available</p>
        <p className="text-xs" style={{ color: 'var(--color-ink-600)' }}>
          Refresh to get the latest update.
        </p>
      </div>
      <button
        type="button"
        onClick={() => setSnoozedUntil(Date.now() + SNOOZE_MS)}
        className="min-h-10 pointer-coarse:min-h-11 rounded-md px-3 text-sm font-medium"
        style={{ color: 'var(--color-ink-600)' }}
      >
        Later
      </button>
      <button
        type="button"
        onClick={() => window.location.reload()}
        className="min-h-10 pointer-coarse:min-h-11 rounded-md px-4 text-sm font-semibold text-on-accent"
        style={{ backgroundColor: 'var(--color-accent)' }}
      >
        Refresh
      </button>
    </div>
  );
}
