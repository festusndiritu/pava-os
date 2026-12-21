# Pava OS

ERP and point-of-sale system for a hardware and steel yard in Kenya: quotes,
invoices, receipts, delivery notes, inventory with FIFO costing, a POS with returns,
part-paid and merged invoices, a leads log, HR and payroll, expenses,
and reporting.

This document is for developers working on the codebase. It covers how to run
it, how it is put together, the rules the code relies on, and how it is
deployed.

## Contents

- [Tech stack](#tech-stack)
- [Repository layout](#repository-layout)
- [Getting started](#getting-started)
- [Configuration](#configuration)
- [Architecture](#architecture)
- [Domain rules](#domain-rules)
- [Product behaviour worth knowing](#product-behaviour-worth-knowing)
- [Deployment](#deployment)
- [Offline use](#offline-use)
- [Receipt printing](#receipt-printing)
- [Sharing, privacy and eTIMS](#sharing-privacy-and-etims)
- [Performance notes](#performance-notes)
- [Known gaps](#known-gaps)
- [Roadmap](#roadmap)

## Tech stack

| Area | Technology |
| --- | --- |
| API | NestJS, Prisma 7 (`@prisma/adapter-pg`), PostgreSQL |
| Web | Next.js (App Router), React, Tailwind CSS, TanStack Query, Recharts |
| PDFs | `@react-pdf/renderer`, loaded on demand |
| Notifications | Web Push (VAPID) through a service worker |
| Runtime | Bun for scripts and builds, Node `>=24.20 <25` (see `.nvmrc`) |
| Hosting | VPS (droplet): images built by GitHub Actions to GHCR, pulled and run by Dokploy; PostgreSQL alongside |

## Repository layout

```
apps/
  api/             NestJS REST API
    prisma/        schema.prisma, migrations/, seed.ts
    src/           one folder per feature module (see Architecture)
  web/             Next.js staff-facing UI
    src/app/       routes; authenticated screens live under (app)/
    src/components UI, grouped by feature
    src/lib        API clients (*-api.ts), hooks, formatting, printing
    public/sw.js   service worker (push notifications only)
tools/
  print-helper/    Windows helper for raw ESC/POS receipt printing
```

Each app has its own `package.json`. The root `package.json` only defines
workspaces and convenience scripts that proxy into `apps/api`.

## Getting started

### Prerequisites

- [Bun](https://bun.sh)
- Node 24.20 or later (`nvm use` reads `.nvmrc`)
- PostgreSQL you can create and migrate a database in

### Setup

1. **API environment.** Copy `apps/api/.env.example` to `apps/api/.env`. At
   minimum set `DATABASE_URL` and `JWT_SECRET`.
2. **Web environment.** Copy `apps/web/env.example` to `apps/web/.env.local`
   (it sets `NEXT_PUBLIC_API_URL=http://localhost:4000`).
3. **Install dependencies** in each app:
   ```
   cd apps/api && bun install
   cd apps/web && bun install
   ```
4. **Migrate and seed** from the repo root:
   ```
   bun run prisma:migrate
   bun run prisma:seed
   ```
   The seed creates an admin user and a few PIN-login staff accounts. It
   prints the admin credentials when it finishes; see `apps/api/prisma/seed.ts`.
5. **Run both apps**, in separate terminals, from the repo root:
   ```
   bun run dev:api
   bun run dev:web
   ```
   The API listens on `:4000` (Swagger UI at `/docs`), the web app on `:3000`.

### Root scripts

| Script | What it does |
| --- | --- |
| `bun run dev:api` | Start the API in watch mode |
| `bun run dev:web` | Start the Next.js dev server |
| `bun run prisma:migrate` | `prisma migrate dev` (creates and applies migrations locally) |
| `bun run prisma:generate` | Regenerate the Prisma client into `apps/api/generated/` |
| `bun run prisma:seed` | Seed an admin and staff accounts |

The generated Prisma client is not committed. Run `prisma:generate` after
cloning and after every schema change.

## Configuration

### API (`apps/api/.env`)

| Variable | Purpose | Default |
| --- | --- | --- |
| `DATABASE_URL` | Runtime connection string. Pooled URL if you use a pooler. | required |
| `DIRECT_URL` | Direct, non-pooled URL used only by `prisma migrate`. Falls back to `DATABASE_URL`. | unset |
| `LIVE_DATABASE_URL` | Direct connection the live-updates listener holds open (`LISTEN`). Never a pooler. Falls back to `DIRECT_URL`, then `DATABASE_URL`. | unset |
| `DB_POOL_MAX` | Maximum pooled connections held by the API. | `5` |
| `JWT_SECRET` | Signs access tokens. Use a long random value. | required |
| `JWT_ACCESS_TOKEN_TTL` | Access token lifetime. | `15m` |
| `ADMIN_INACTIVITY_MINUTES` / `STAFF_INACTIVITY_MINUTES` | Idle time before a session expires, per role. | `30` / `60` |
| `SESSION_MAX_HOURS` | Absolute session lifetime regardless of activity. | `12` |
| `PORT` | HTTP port. | `4000` |
| `WEB_ORIGIN` | Comma-separated web origins allowed to call the API (CORS and origin check). | `http://localhost:3000` |
| `COOKIE_SAMESITE` | `lax`, `strict` or `none`. Set `none` only if web and API are on different sites. | `lax` |
| `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` / `VAPID_SUBJECT` | Web Push keys. Generate with `bun run vapid:generate` in `apps/api`. Push is disabled when the keys are missing. | unset |
| `REMINDER_HOUR` | Local hour (0-23) for the daily lead follow-up summary and reorder summary. | `8` |
| `REMINDER_TIMEZONE` | Time zone for those schedules and reorder day boundaries. | `Africa/Nairobi` |
| `BUSINESS_TIMEZONE` | Time zone for dashboard day boundaries. | `Africa/Nairobi` |

Never commit `.env` files. They are git-ignored; if one ever leaves your
machine, rotate `JWT_SECRET` and the VAPID keys.

### Web (`apps/web/.env.local`)

| Variable | Purpose |
| --- | --- |
| `NEXT_PUBLIC_API_URL` | Base URL of the API. |

## Architecture

### API

`apps/api/src` has one NestJS module per feature, registered in
`app.module.ts`: `auth`, `users`, `products`, `brands`, `categories`, `units`,
`inventory`, `documents` (quotes, invoices, receipts, delivery notes,
returns), `customers`, `contacts`, `leads`, `hr`, `payroll`, `expenses`,
`dashboard`, `analytics`, `settings`, `audit` and `notifications`.
Shared helpers are in `common/` (money rounding, validators, paging, local
time helpers, the Prisma exception filter).

`main.ts` sets up, in order: CORS and a cross-origin write check driven by
`WEB_ORIGIN`, the Prisma exception filter, a global `ValidationPipe`
(`whitelist` and `transform` on), `GET /health` (no database access) and the
Swagger UI at `/docs`.

### Authentication and authorization

- Admins sign in with email and password; cashiers and staff can sign in with
  a PIN (`POST /auth/login/pin`).
- Sessions are `httpOnly` cookies: a short-lived access token (`pava_at`) and a
  refresh token (`pava_rt`, only sent to `/auth`). Page scripts never see
  either. Session cookies are set in `auth/session-cookies.ts`.
- Idle and absolute session limits come from the inactivity and
  `SESSION_MAX_HOURS` settings. The web app also signs the user out on
  inactivity.
- Roles are `ADMIN` and `STAFF`. Access to areas is controlled by per-user
  permissions on the `Module` enum in `schema.prisma` (`POS`, `PRODUCTS`,
  `INVENTORY`, `LEADS`, and so on). Routes are protected with the guards and
  decorators in `apps/api/src/auth/`.
- Sensitive actions write to the audit log (`audit/audit.service.ts`): money,
  stock, permissions, edits, cancellations and permanent deletions, plus failed
  sign-ins. Routine sign-ins/sign-outs and category, brand and unit edits are
  deliberately not logged, so the trail stays readable. Do not remove or skip
  the audit calls that remain when refactoring.

### Web

- Routes under `src/app/(app)/` are the authenticated screens; `login/` is
  public. `/` is only a doorway that forwards to the last page visited (or the
  dashboard, or sign-in). The shell (sidebar, top bar) is in `components/shell/`.
- Each backend area has a typed client in `src/lib/*-api.ts`, built on
  `lib/api.ts`. Auth state is in `lib/auth-context.tsx`.
- POS data uses TanStack Query (`QueryClientProvider` in
  `app/providers.tsx`). Other lists use the `useServerTable` hook.
- Per-user client state (the cart, till) is persisted with
  `lib/use-persisted-state.ts`.

### Background work in the API

There is no job queue. The API runs a few in-process timers, so they only run
while the process is up. They are written so that an idle shop causes **no**
database traffic (see [Deployment](#deployment)).

| Job | Where | When it runs |
| --- | --- | --- |
| Lead follow-up summary (push) | `notifications/follow-up-reminder.service.ts` | Once a day at `REMINDER_HOUR`; once ~30 s after boot if the hour has passed; a few retries after a temporary push failure; a debounced check when a lead is saved with a follow-up due today. Each user is sent at most one summary a day (`FollowUpDigest`). |
| Reorder alerts | `inventory/reorder-alert.service.ts` | About 2 minutes after any stock change (debounced), once a day at `REMINDER_HOUR`, and once ~60 s after boot. Alerts are de-duplicated in `ReorderAlert`; the morning summary in `ReorderDigest`. |

Do not reintroduce fixed-interval polling (`setInterval`) that touches the
database. Schedule to a specific time or react to an event instead.

### Dashboard figures

One definition of a sale everywhere on the dashboard: an invoice or receipt that
is fully **PAID**, counted on the day it was paid (`paidAt`), **net of returns**
counted on the day of the return at the amount refunded (which already has the
bill-level discount taken off). Quotes, delivery notes and merged statements are
never sales. A part-paid invoice is not a sale yet: it shows under *unpaid* with
what is still owed. Returns against an unpaid invoice are not deducted.

- Trends compare equal stretches of time: "so far today" against the same hours
  yesterday, the last 7 (30, 90) days up to now against the same length ending
  that long ago. The server returns the previous figure beside each total.
- Revenue by product uses the same basis, with the bill discount spread over the
  lines the way a return spreads it, less what came back.
- Payment mix is how customers paid, before returns.
- Recent sales are ordered and dated by `invoicedAt ?? createdAt`, the date the
  Invoices screen shows, so a quote invoiced today is at the top.
- Business days are Nairobi days (`BUSINESS_TIMEZONE`), done in SQL.
- Dashboard type: regular and medium weights only, muted labels, amounts in the
  sans font with tabular figures (`.num`); `.data-num` (monospace) stays for
  tables and codes.

### Live updates

A change committed in the database reaches every open screen without a reload.

1. Statement-level triggers (migration `live_change_notifications`) call
   `pg_notify('pava_changes', <table>)` after any insert, update or delete on the
   sales, stock, customer, contact, lead and expense tables. Postgres delivers
   the notification only when the transaction commits.
2. `LiveService` (`apps/api/src/live`) keeps one dedicated connection on `LISTEN`.
   It merges bursts (150 ms), clears the reorder plan memo when stock-related
   tables change, and reconnects with backoff, treating everything as changed
   afterwards. This connection must be direct, never through a pooler.
3. `GET /live/stream` is a server-sent-events stream, one per open tab. It sends
   `change` signals (filtered to the tables the person's modules may see) and
   `snapshot` results for the live queries the tab asked for with
   `PUT /live/subscriptions`. A live query (today: `dashboard`) is a named server
   function; it is worked out once per role-and-permissions, shared by everyone
   who sees the same thing, re-run when its tables change (and when the business
   day rolls over), and only sent when the result differs.
4. The stream never renews a session. Every minute the API re-checks each open
   stream's session with the rules `/auth/refresh` applies (revoked, expired,
   idle, user switched off) and closes it if it fails; permission changes made by
   an admin take effect on an open stream within that minute. A stream is refused
   up front when its session has already ended.
5. On the web, `lib/live.ts` holds the single stream per tab. `useLive(name)`
   returns a pushed result (the dashboard); `useServerTable({ live: [...] })`
   refreshes the page of a list quietly when one of its tables changes (a refetch
   of that one page, because a sorted, filtered, paged list cannot be patched in
   the browser). If the stream delivers nothing for 6 s the dashboard loads once
   the ordinary way and says "Not live".

Behind a reverse proxy the stream needs response buffering off (the API sends
`X-Accel-Buffering: no`; Traefik/Dokploy needs nothing more). A heartbeat every
25 s keeps idle-timeout proxies from cutting it.

### Reorder planning

`inventory/reorder.service.ts` replays the last 90 days of inventory movements
backwards from current stock to estimate demand per item, then
`reorder.calc.ts` turns that into a reorder point and suggested quantity.
Movements are summed per product, local day and type in SQL. The result is
cached for 3 minutes in memory. Anything that changes stock or planning inputs
must call `ReorderService.invalidate()`: `InventoryService` already does this
through `ReorderAlertService.stockChanged()` for receipts, sales, adjustments,
returns and opening balances, and `ProductsService` does it for product and
family edits. If you add a new code path that writes `stockQuantity`, route it
through `InventoryService` or call `stockChanged()`.

## Domain rules

These are conventions the code depends on. Please follow them.

- **Money and quantities are whole numbers.** Prices and every stored amount
  are whole Kenyan shillings (no cents), and quantities are whole units. All
  such Prisma columns are `Int`. DTOs reject decimals at the API boundary
  (`common/validation/money.validator.ts#IsMoney` for money, `@IsInt()` for
  quantities), and `common/money.ts#roundMoney` cleans up float drift from
  arithmetic (FIFO costing, transport allocation, payroll) before anything is
  persisted.
- **Phone numbers** are stored as 10-digit Kenyan mobile numbers (`07xxxxxxxx`
  or `01xxxxxxxx`). `common/validation/phone.validator.ts` normalises
  `+254`/`254` prefixed and spaced input before validating.
- **FIFO costing.** Stock is held in cost batches. Sales draw down batches
  oldest first through `InventoryService.consumeFifo`, so batches and
  `Product.stockQuantity` never drift apart. Do not edit `stockQuantity`
  directly.
- **Delivery notes are not stored.** They are built on screen from their order
  (`buildDeliveryNoteViewModel`) and carry the order's number under the delivery
  note prefix from Settings (`INV-2026-000012` prints and shares as
  `DN-2026-000012`); the order's own number appears as the order reference. The
  API still has `POST /documents/:id/delivery-note` that stores one with its own
  sequence, but the web app does not use it.
- **Soft delete is the default.** `Customer`, `Product`, `Lead` and `Contact`
  have an `active` flag. The normal `DELETE` route archives; `POST :id/restore`
  reverses it. `Employee` uses `employmentStatus: TERMINATED` instead.
- **Hard delete is separate and narrow.** `DELETE :id/permanent` exists for
  Product, Customer, Lead, Contact and Employee. It is admin-only, works only
  on already-archived records, and is refused if the record has real history
  (sales, ledger entries, price history, stock movements, payroll). It exists
  to clean up mistakes, not to erase business history.
- **No product photography.** The POS renders products as category icons
  (`components/pos/ProductIcon.tsx`). There is no image upload and none should
  be added without a real product-photography workflow.
- **Migrations are additive.** Do not make destructive schema changes without
  a plan for existing production data.

## Product behaviour worth knowing

Read this before changing the till or back office.

**POS (desktop).** Products are a narrow list of compact rows, and the cart
takes the rest of the screen: customer picker, lines, fulfilment, total and
*Complete sale*. A bar under the product list holds the rest:

- **M-Pesa** selects that payment type straight away.
- **Cash** and **Split** open a dialog: amount received and, when it exceeds
  the total, the change to give back (only ever out of cash).
- **Pay later**, **Transport**, **Hold**, and **Recent sales** (the last 15,
  opening the usual document view for reprinting).
- **Make quote** saves the cart as a quote: no stock taken, nothing paid. Shown
  only to users with the Quotes or Invoices permission.

On a phone the cart is a single full-screen sheet.

**Fulfilment and transport** are always the cashier's choice, in the cart,
quote form (transport), quote-to-invoice (fulfilment) and invoice-edit
requests. Fulfilment starts from the shop's stock as a suggestion, with
*All from shop* and *All from elsewhere* shortcuts. The cart is kept in the
browser per signed-in user so a refresh or idle sign-out doesn't lose it, and
removing a line offers Undo.

**Backorders on invoice edits.** Approving an edit request that adds units
beyond what is on the shelf does not simply refuse. The admin sees what is
short and chooses, per line, how much comes from the shop; the rest is marked
as sourced elsewhere (optionally naming the source). A line cannot go below
what it already took from the shelf, and asking for more than the shelf holds
is refused. What was sourced elsewhere is kept in the audit log.

**Adding stock without a cost.** In *Adjust stock* the unit cost is optional.
Left blank, it uses the product's last cost or is stored as "no cost recorded".
Those units are flagged on the product and inventory pages, and profit on them
looks higher than it really is because their cost counts as zero. Receiving
stock from a supplier always requires a cost.

**No customer credit.** The shop does not give credit or hold customers'
money. A sale is paid in full at the till, or released now as an invoice that
is paid later (in parts if need be; see Invoices). Change is always given back.
A few customers may still carry an old account balance from before this
changed; it is shown on their screen and is only ever cleared, never added to.
An admin uses *Clear old balance* (with a note) to close it: a ledger entry
plus an audit record, never a sale or shop income.

## Deployment

Production runs on a VPS. GitHub Actions builds the images and pushes them to
GHCR (`.github/workflows/web-image.yml` for the web app), then triggers a
Dokploy deploy hook. Dokploy pulls the image and runs it next to PostgreSQL.

- **Secrets and variables.** `DOKPLOY_DEPLOY_HOOK` is a repository secret.
  `NEXT_PUBLIC_API_URL` is baked into the web image at build time, so changing
  the API address means rebuilding the web image.
- **Migrations.** `prisma migrate deploy` applies the SQL in
  `apps/api/prisma/migrations`. Some migrations drop columns, so take a
  database backup before deploying them.
- **Health.** `GET /health` never touches the database, so it is safe for an
  uptime check.
- **Background work.** Follow-up and reorder summaries run on in-process timers
  (see [Background work](#background-work-in-the-api)), so the API process must
  stay running.

## Offline use

The till keeps working when the internet drops. This is deliberately narrow: only
**ringing up a plain walk-in sale** and **looking up prices** work offline.
Everything else (customers' accounts, pay-later, transport, holds, quotes,
returns, edits, stock changes, reports) needs a connection and says so.

How it works:

- **App shell.** `apps/web/public/sw.js` caches the hashed `/_next/static/*`
  files and, as a fallback only, the last page loads. Page loads always try the
  network first (cached copy used if there is no answer within 4 s). API calls
  are never cached by the service worker. It is registered on every production
  load (`app/providers.tsx`).
- **Catalogue on the device.** `lib/offline.ts` keeps all active products,
  categories and the business settings in IndexedDB (never cost prices),
  refreshed at most every 5 minutes while online. When the server can't be
  reached, product lists and search fall back to that copy (`listProducts`,
  `listCategories`). Offline sales reduce the device's stock counts so the next
  offline sale sees them.
- **Sale outbox.** `lib/outbox.ts`. Checkout sends the sale with a client
  generated `clientId` and a 15 s timeout. If the server can't be reached the
  sale is written to the outbox first, a receipt with a temporary number
  (`OFF-XXX-0001`) is printed, and the sale is sent when the connection returns
  (on `online`, when the app is opened or shown, and every minute while waiting),
  oldest first, only by the person who rang it up. Printing works offline because
  the print helper runs on localhost.
- **Idempotency (server).** `Document.clientId` is unique. `POST
  /documents/pos-sale` returns the existing sale if it sees the same `clientId`
  again, so retries, double taps and requests that timed out after succeeding can
  never record a sale twice.
- **Replay rules (server).** A sale sent with `offline: true` is recorded even if
  the shelf count has since dropped (the goods already left) and the shortfall is
  flagged through the usual `document.stock_override_used` audit entry. The sale is
  stamped with the time it happened (rejected if more than 30 days old), the audit
  entry has `source: offline`, the temporary number and whether the server's total
  differs from the receipt printed. A sale the server refuses (for example a
  discount over the limit) stays in the outbox marked "needs attention" with the
  reason; nothing is ever dropped silently.
- **Sign-in.** The last signed-in person is remembered on the device (an explicit
  *Sign out* forgets them; the idle timer and an expired session don't). If the
  server can't be reached when the app opens, it opens in **offline till mode** as
  that person, limited to `/pos` (prices and walk-in sales). Back online, the session
  is re-checked and a stale one goes to sign-in. Idle sign-out is also paused while
  offline or while sales are waiting. Signing in itself needs the server.

Things to keep in mind when changing the till:

- Anything added to the checkout payload must be safe to send later, or must block
  offline mode in `offlineBlocker()` (`app/(app)/pos/page.tsx`).
- The offline receipt is built from the cart's own totals (`buildOfflineReceipt`);
  keep it in step with how the server prices a plain sale.

## Receipt printing

Receipts can print straight to a USB thermal printer from the browser using the
Windows helper in `tools/print-helper/`, which sends ESC/POS bytes to the print
spooler as a raw job (no print dialog, automatic cut, logo). Setup, the
allowed-origins setting and a no-printer dry-run mode are in
[`tools/print-helper/README.md`](tools/print-helper/README.md). The browser
side is in `apps/web/src/lib/escpos*.ts` and `print-thermal.ts`.

## Sharing, privacy and eTIMS

- **Sharing** (`lib/pdf.ts`) hands the PDF to the system share sheet on every
  device that has one (phones, and Windows/Mac/ChromeOS computers, where the
  installed WhatsApp app is listed). Where the browser cannot share files
  (Linux) the file is downloaded. WhatsApp Web is never opened. The WhatsApp
  icons on Leads and Contacts open the installed app (`whatsapp://`) on a
  computer, so no browser tab is created (`lib/whatsapp.ts`).
- **Masking** (`lib/mask.ts`): quotes, invoices and receipts print the
  customer's KRA PIN and phone with the middle hidden (`P051****67X`,
  `0712***678`). Delivery notes keep the real phone, and the customer screens
  show everything in full. `customerPhone` on the view model stays the real
  number; renderers use `customerPhoneShown` / `customerKraPinShown`.
- **eTIMS**: sales are rung up on eTIMS by hand. The invoice number from that
  receipt is typed into the document drawer (`PATCH /documents/:id/etims`) and
  prints as `eTIMS Inv: …`. Pava does not talk to KRA, and the eTIMS receipt
  remains the tax document.

## Overlays and the Back button

Every dialog, sheet and drawer goes through `useOverlay` (`components/ui/Modal.tsx`),
which uses `lib/use-overlay-history.ts`: an open overlay owns one history entry,
Back closes the top overlay (through the same path as Escape, so a dirty form
still asks first), and closing any other way removes the entry. The phone
action-menu and select sheets and the POS cart sheet use `useOverlayHistory`
directly. A new full-screen sheet that is not built on `Modal` or `Drawer` must
call it too, or Back will leave the page. A reload with a sheet open leaves one
stale entry, which is cleared when the app starts. A link inside a sheet, or a
`router.push` from one, would otherwise be undone by the sheet closing, so code
that navigates from an overlay calls `noteNavigation()` first (plain links are
detected automatically); the entry the sheet leaves behind is skipped on Back.

## New-version prompt

Each web image is built with `NEXT_PUBLIC_BUILD_ID` set to the commit (the
`web-image.yml` build argument; a local build is `dev` and never prompts). The
server answers `GET /version.json` with that id and never caches it
(`app/version.json/route.ts`, plus a no-store header in `next.config.ts`).
`components/shell/UpdatePrompt.tsx` compares it with the id the tab was built
with when the tab gains focus, the device comes back online, and every five
minutes (not while hidden or offline). On a mismatch it shows a *New version
available* card with **Refresh** and **Later**. It never reloads on its own and
stays hidden while a till cart exists or sales are waiting in the outbox
(`saleInProgress` in `lib/update-check.ts`), so the person chooses the moment.
A new place that keeps work-in-progress only in memory should be added to that
check.

## Archive, restore and delete

Every record type with an API delete has the same three steps on screen:
archive, restore, and an admin-only **Delete permanently** that only appears on
an archived record. Permanent delete always goes through
`components/ui/PermanentDeleteDialog.tsx`, which says what is lost and, when the
server refuses (the record has sales, ledger, payroll or conversion history),
shows that reason inside the dialog and leaves the record archived. Do not
build a screen-specific confirm for it.

- Customers, products: the detail drawer.
- Leads: the Archived tab (row menu); contacts: the Active/Archived switch (row
  menu), both with bulk archive and restore.
- Employees have no archive flag: **Terminated** is the archived state,
  *Terminate* and *Reinstate* are archive and restore, and permanent delete
  needs Terminated plus no advance or payroll history.

## Performance notes

- POS product browsing, search and categories use TanStack Query. Anything that
  changes stock invalidates the `['pos-products']` queries so the till
  refreshes.
- The PDF renderer is loaded on demand (`await import('lib/pdf/document-pdf')`)
  rather than bundled into every screen.
- Calls that only need the newest rows pass a `limit` (POS product lists, the
  returns dialog's sale search) instead of downloading everything.
- The unread-notification count refreshes on tab focus, on in-app events and on
  push messages, with a slow 4-minute fallback poll that pauses while the tab is
  hidden.
- Indexes for document lists (type, status, date), customer, paid date, source
  document and items by product come from the `performance_indexes` migration.

## Known gaps

- No automated tests yet.
- A stock batch's unit cost can't be corrected after the stock is received or
  adjusted in, so units added without a cost stay uncosted.
- Analytics sums over long date ranges load every sale in the range into memory.
  Fine at current volume; move them into SQL `GROUP BY` if it grows. (The
  dashboard already aggregates in SQL.)
- API hardening (rate limiting, `helmet`) hasn't been done.
- Audit writes are awaited inside requests (one extra round trip each). They
  are deliberately not deferred, so no entry can be lost.
- Invoices are paid in full or not at all, and separate invoices cannot be
  settled together. Planned as item 6.
- Leads keep one `notes` string that each edit overwrites. Planned as item 5.

## Roadmap

Open work is tracked in [`PLAN.md`](PLAN.md): six items, each delivered as its
own patch (login PIN pad, mobile back navigation, new-version refresh prompt,
deletions, leads activity log, partial and merged invoices). Keep the status
table there current, and update this README in the same change when a patch
alters behaviour described above.
