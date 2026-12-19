import { BUILD_ID } from '../../lib/build-id';

// Read by open tabs to learn whether a newer build has been deployed. Must never be served from a cache.
export const dynamic = 'force-dynamic';

export function GET() {
  return Response.json({ build: BUILD_ID }, { headers: { 'Cache-Control': 'no-cache, no-store, must-revalidate' } });
}
