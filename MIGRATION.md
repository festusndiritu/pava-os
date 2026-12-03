# Moving Pava OS from Render + Neon to the shop PC

**End state:** four containers on the shop PC (Postgres, API, web, Cloudflare tunnel). Phones and the till
use the same address as today (`https://pava.mizzenmast.dev`), so installed apps, push subscriptions and any
offline sales waiting on a device carry over. Nothing is opened on your router.

```
phone / till  ->  Cloudflare (HTTPS)  ->  tunnel container  ->  web :3000
                                                           ->  api :4000  ->  db (Postgres)
```

The migration only *reads* from Neon. Until you take real sales on the new system, going back is just
un-suspending Render and pointing DNS back at Vercel.

## 0. Prepare (any time, no downtime)

1. **Install** on the shop PC: [Podman Desktop](https://podman-desktop.io) (it sets up WSL2 and Podman; accept
   its offer to install the Compose tool), Git, and optionally [rclone](https://rclone.org) for offsite backups.
2. **Podman VM memory.** On Windows, Podman runs inside WSL2, and WSL2 takes its limits from
   `%UserProfile%\.wslconfig`, not from `podman machine init` flags. Create or edit that file:
   ```
   [wsl2]
   memory=4GB
   processors=2
   swap=4GB
   ```
   Then `wsl --shutdown`, and `podman machine start` (run `podman machine init` first if `podman machine list` is empty).
   Next.js needs about 4 GB to build; the PC should have 8 GB or more in total. The disk image grows by itself.
3. **Copy this kit into the repo root**, so that `compose.yaml` sits next to the root `package.json` and the
   `deploy\` folder is beside `apps\`.
4. *Optional:* delete the `SpeedInsights` import and the `<SpeedInsights />` line in
   `apps/web/src/app/layout.tsx`. It is Vercel-only and just causes a harmless 404 elsewhere.
5. **Cloudflare tunnel.** The domain's DNS must be on Cloudflare (free plan is fine). Then
   Zero Trust > Networks > Tunnels > *Create tunnel* > Cloudflared, name it `pava`, copy the token.
   Add one public hostname now: `pava-api.mizzenmast.dev` -> HTTP -> `api:4000`.
   (The `pava.` hostname waits until cutover because its DNS record currently points at Vercel.)
6. **Fill in `.env`:** copy `.env.example` to `.env`. Take `VAPID_*` from **Render's** environment tab, not
   from your dev `.env`. Check Neon's Postgres version (`select version();`) and set `PG_VERSION` to it or higher.
7. **Build and smoke test:**
   ```
   podman compose build
   podman compose up -d db api web
   curl http://localhost:4000/health        # {"status":"ok"}
   podman compose down -v                   # wipes the empty test database
   ```
   This also proves all migrations apply to a fresh database.

## 1. Cutover (after closing, about 30 minutes)

1. Make sure no till or phone shows sales waiting to sync, then **suspend the API on Render**.
2. In Neon, copy the **direct** connection string (the host without `-pooler`), then:
   `.\deploy\migrate-from-neon.ps1 -NeonUrl 'postgresql://...'`
   It dumps Neon, restores locally, saves a copy of the Neon dump in `C:\pava-backups`, and compares row counts
   for every table. Carry on only if it says all tables match.
3. `podman compose up -d`. The API sees the migration history came across and starts straight away.
4. **Cloudflare DNS:** delete the existing `pava` record that points at Vercel, then add the public hostname
   `pava.mizzenmast.dev` -> HTTP -> `web:3000` on the tunnel.
5. **Check:** open the site on your phone (mobile data, not the shop Wi-Fi), sign in, compare today's dashboard
   with what you remember, open an old invoice, ring a test sale and void or return it, print a receipt from the
   shop PC. Re-allow notifications if a phone asks. The print helper needs no change because the web address
   is unchanged.
6. In an **admin** PowerShell: `.\deploy\install-tasks.ps1` (add `-OffsiteRemote 'gdrive:pava-backups'` once
   rclone is configured). This starts everything at logon, backs up at 02:00 and 13:00, and turns off sleep.

## 2. Make the PC dependable (this is the part that replaces Render's uptime)

- **Auto-login** for the Windows account that owns the Podman VM (`netplwiz`, or Sysinternals *Autologon*).
  Without it, after a power cut the system sits at the login screen and the site is down.
- **BIOS/UEFI:** set *Restore on AC power loss* (or *AC Back*) to **Power On**.
- **UPS** (even a small one). Power cuts mid-write are what corrupt databases.
- **Windows Update:** set active hours, and avoid forced restarts during trading hours.
- **Backups:** an on-PC backup does not survive a dead disk. Use a second drive or `-OffsiteRemote`.
  Once, try `.\deploy\restore-pava.ps1` on a spare machine so you know it works before you need it.
- **Cloudflare rules (free plan):** rate-limit `/auth/login*` and the PIN login to about 10 requests a minute
  per IP, and block the path `/docs` on `pava-api.`. The API has no rate limiting of its own, and PINs are
  short, so don't leave it open to the internet without this.
- After 1 to 2 weeks without problems, delete the Neon project and the Render service.

## 3. Everyday commands (run in the repo folder)

| Task | Command |
| --- | --- |
| Status | `podman ps` |
| Logs | `podman logs -f pava-api` (or `pava-web`, `pava-db`, `pava-tunnel`) |
| Restart everything | `podman compose restart` |
| Deploy new code | `.\deploy\update-pava.ps1` (backs up first; migrations run on API start) |
| Manual backup | `.\deploy\backup-pava.ps1` |
| Database shell | `podman exec -it pava-db psql -U pava -d pava` |

Do **not** run `prisma:seed`. It would create the default admin from `seed.ts`; your real users came over with the data.

## Notes

- Postgres data lives in a Podman volume inside the VM, not in a normal Windows folder. Backups are what
  protect it. Don't run `podman machine rm` or `podman compose down -v` on the live system.
- The API stays on UTC like it was on Render. Business-day logic still uses `Africa/Nairobi` from the env vars.
- If the PC is off or offline, the till's existing offline mode still rings walk-in sales and syncs them later.
