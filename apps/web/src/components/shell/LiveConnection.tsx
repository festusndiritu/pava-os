'use client';

import { useEffect } from 'react';
import { useAuth } from '../../lib/auth-context';
import { startLive, stopLive } from '../../lib/live';

/** Keeps the live stream open for as long as someone is signed in (and not in offline till mode). */
export function LiveConnection() {
  const { user, offlineSession } = useAuth();
  const active = !!user && !offlineSession;

  useEffect(() => {
    if (!active) return;
    startLive();
    return stopLive;
  }, [active]);

  return null;
}
