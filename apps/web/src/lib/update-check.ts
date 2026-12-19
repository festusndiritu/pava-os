import { PENDING_FLAG } from './outbox';
import { BUILD_ID } from './build-id';

/** What the server is running right now, or null if it can't be read (offline, mid-deploy, a gateway error page). */
export async function fetchServerBuild(fetchImpl: typeof fetch = fetch): Promise<string | null> {
  try {
    const res = await fetchImpl('/version.json', { cache: 'no-store', signal: AbortSignal.timeout(8000) });
    if (!res.ok) return null;
    const body = (await res.json()) as { build?: unknown };
    return typeof body.build === 'string' && body.build ? body.build : null;
  } catch {
    return null;
  }
}

/** True when the server is on a different real build than this tab was loaded with. */
export function isNewBuild(server: string | null, current: string = BUILD_ID): boolean {
  return !!server && server !== 'dev' && current !== 'dev' && server !== current;
}

/**
 * A sale is being rung up or is waiting to send. The till keeps its cart under `pava:till:<user>:cart` only while it
 * holds something (see usePersistedState), and the outbox sets a flag while sales are queued or sending.
 */
export function saleInProgress(storage: Pick<Storage, 'length' | 'key' | 'getItem'> = localStorage): boolean {
  try {
    if (storage.getItem(PENDING_FLAG)) return true;
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (key && key.startsWith('pava:till:') && key.endsWith(':cart')) return true;
    }
  } catch {
    /* storage unavailable: treat as no sale */
  }
  return false;
}
