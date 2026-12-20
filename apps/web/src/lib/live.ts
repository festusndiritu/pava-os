'use client';

import { useEffect, useRef, useSyncExternalStore } from 'react';
import { apiFetch } from './api';

/**
 * Live updates. One stream per tab (server-sent events) carries two things from the API:
 *
 *  - snapshots: results the server keeps current (the dashboard) and pushes, so nothing is fetched;
 *  - change signals: "these tables changed", which lists use to refresh the page they are showing.
 *
 * The stream never refreshes the session. Only /auth/refresh does that, so an unattended screen
 * still signs out when it should. If the session has ended the server refuses the stream, and we keep
 * retrying quietly until the person's next activity renews it.
 */

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000';

export type LiveStatus = 'off' | 'connecting' | 'live' | 'reconnecting';

const MAX_BACKOFF_MS = 30_000;

let status: LiveStatus = 'off';
let wanted = false;
let source: EventSource | null = null;
let connId: string | null = null;
let everLive = false;
let attempt = 0;
let retryTimer: ReturnType<typeof setTimeout> | null = null;
let syncQueued = false;

const snapshots = new Map<string, unknown>();
const retained = new Map<string, number>();

const storeListeners = new Set<() => void>();
const changeListeners = new Set<(tables: string[]) => void>();

const emit = () => storeListeners.forEach((l) => l());

function setStatus(next: LiveStatus) {
  if (status === next) return;
  status = next;
  emit();
}

function notifyChange(tables: string[]) {
  changeListeners.forEach((l) => l(tables));
}

// ───────────────────────── subscriptions ─────────────────────────

function queueSync() {
  if (syncQueued) return;
  syncQueued = true;
  queueMicrotask(() => {
    syncQueued = false;
    void syncSubscriptions();
  });
}

async function syncSubscriptions() {
  const id = connId;
  if (!id) return;

  try {
    await apiFetch('/live/subscriptions', {
      method: 'PUT',
      body: JSON.stringify({ id, queries: [...retained.keys()] }),
      // Not a way to renew the session: a 401 here just means the stream is about to be refused too.
      auth: false,
    });
  } catch {
    // Nothing to do. The stream's own errors and the page's fallback cover it.
  }
}

function retainQuery(name: string) {
  retained.set(name, (retained.get(name) ?? 0) + 1);
  queueSync();

  return () => {
    const left = (retained.get(name) ?? 1) - 1;
    if (left <= 0) {
      retained.delete(name);
      snapshots.delete(name);
      emit();
    } else {
      retained.set(name, left);
    }
    queueSync();
  };
}

// ───────────────────────── connection ─────────────────────────

function clearRetry() {
  if (retryTimer) clearTimeout(retryTimer);
  retryTimer = null;
}

function scheduleRetry() {
  if (!wanted || retryTimer) return;
  const base = Math.min(MAX_BACKOFF_MS, 1_000 * 2 ** attempt++);
  retryTimer = setTimeout(() => {
    retryTimer = null;
    connect();
  }, base * (0.7 + Math.random() * 0.6));
}

function connect() {
  if (!wanted || source || typeof EventSource === 'undefined') return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    setStatus(everLive ? 'reconnecting' : 'connecting');
    return; // the 'online' event reconnects
  }

  setStatus(everLive ? 'reconnecting' : 'connecting');

  const es = new EventSource(`${API_URL}/live/stream`, { withCredentials: true });
  source = es;

  es.addEventListener('ready', (e) => {
    if (source !== es) return;
    connId = JSON.parse((e as MessageEvent).data).id;
    attempt = 0;
    setStatus('live');

    // Anything could have changed while we were away.
    if (everLive) notifyChange(['*']);
    everLive = true;

    void syncSubscriptions();
  });

  es.addEventListener('snapshot', (e) => {
    const { q, data } = JSON.parse((e as MessageEvent).data) as { q: string; data: unknown };
    if (!retained.has(q)) return;
    snapshots.set(q, data);
    emit();
  });

  es.addEventListener('change', (e) => {
    const { tables } = JSON.parse((e as MessageEvent).data) as { tables: string[] };
    notifyChange(tables);
  });

  es.onerror = () => {
    // EventSource would retry on its own, but it cannot tell "network blip" from "refused", and it
    // retries on a fixed short timer. Close it and back off ourselves.
    es.close();
    if (source === es) {
      source = null;
      connId = null;
    }
    setStatus(wanted ? 'reconnecting' : 'off');
    scheduleRetry();
  };
}

function reconnectNow() {
  if (!wanted || source) return;
  clearRetry();
  attempt = 0;
  connect();
}

function onOnline() {
  reconnectNow();
}

function onVisible() {
  if (document.visibilityState === 'visible') reconnectNow();
}

export function startLive() {
  if (wanted) return;
  wanted = true;
  window.addEventListener('online', onOnline);
  document.addEventListener('visibilitychange', onVisible);
  connect();
}

export function stopLive() {
  wanted = false;
  window.removeEventListener('online', onOnline);
  document.removeEventListener('visibilitychange', onVisible);
  clearRetry();
  source?.close();
  source = null;
  connId = null;
  everLive = false;
  attempt = 0;
  // The next person to sign in on this device must not glimpse the last one's numbers.
  snapshots.clear();
  setStatus('off');
}

// ───────────────────────── hooks ─────────────────────────

function subscribeStore(listener: () => void) {
  storeListeners.add(listener);
  return () => {
    storeListeners.delete(listener);
  };
}

export function useLiveStatus(): LiveStatus {
  return useSyncExternalStore(subscribeStore, () => status, () => 'off' as LiveStatus);
}

/** A result the server keeps current and pushes. `data` is null until the first one arrives. */
export function useLive<T>(name: string): { data: T | null; status: LiveStatus } {
  useEffect(() => retainQuery(name), [name]);

  const data = useSyncExternalStore(
    subscribeStore,
    () => (snapshots.get(name) as T | undefined) ?? null,
    () => null,
  );

  return { data, status: useLiveStatus() };
}

/**
 * Runs `onChange` when any of `tables` changes (or after the stream reconnects, since changes may
 * have been missed). Bursts are merged, so a sale that touches six tables calls it once.
 */
export function useLiveChange(tables: readonly string[], onChange: () => void) {
  const callback = useRef(onChange);
  callback.current = onChange;

  const key = tables.join('|');

  useEffect(() => {
    if (!key) return;
    const mine = new Set(key.split('|'));
    let timer: ReturnType<typeof setTimeout> | null = null;

    const listener = (changed: string[]) => {
      if (!changed.includes('*') && !changed.some((t) => mine.has(t))) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        callback.current();
      }, 120);
    };

    changeListeners.add(listener);
    return () => {
      changeListeners.delete(listener);
      if (timer) clearTimeout(timer);
    };
  }, [key]);
}
