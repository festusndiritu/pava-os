import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  allowedDevOrigins: ['192.168.100.167'],
  async headers() {
    return [
      {
        // Open tabs poll this to learn whether a newer build is live (see UpdatePrompt), so it can never be cached.
        source: '/version.json',
        headers: [{ key: 'Cache-Control', value: 'no-cache, no-store, must-revalidate' }],
      },
      {
        // Browsers re-check the service worker file on their own; this just
        // makes sure no CDN or HTTP cache sits in front of that check.
        source: '/sw.js',
        headers: [
          { key: 'Cache-Control', value: 'no-cache, no-store, must-revalidate' },
          { key: 'Content-Type', value: 'application/javascript; charset=utf-8' },
        ],
      },
    ];
  },
};

export default nextConfig;
