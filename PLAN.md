# Pava OS: work plan

The open work, one item per patch. Each item lands on its own, is tested on its
own, and is ticked off here in the same commit. Do not bundle them.

Rules for every patch:

- One item at a time, delivered as a single `git apply`-able patch.
- Migrations are additive only (see README, *Domain rules*).
- Do not skip the audit calls on money, stock, permission and deletion paths.
- When a patch lands, update its row in the table below and anything in the
  README it makes stale.

## Order and status

| # | Item | Needs a migration | Status |
| --- | --- | --- | --- |
| 1 | [Login PIN pad](#1-login-pin-pad) | no | patch ready |
| 2 | [Mobile back navigation](#2-mobile-back-navigation) | no | patch ready |
| 3 | [New-version refresh prompt](#3-new-version-refresh-prompt) | no | patch ready |
| 4 | [Deletions](#4-deletions) | no | patch ready |
| 5 | [Leads activity log](#5-leads-activity-log) | yes | patch ready (reworked as a relationship log) |
| 6 | [Partial and merged invoices](#6-partial-and-merged-invoices) | yes | patch ready (part payments, merging) |
| 7 | [Live updates](#7-live-updates) | yes | patch ready |
| 8 | [Dashboard fixes](#8-dashboard-fixes) | no | patch ready |

Small and self-contained items go first so each can be checked on a phone
quickly. Invoices go last because they change money rules and the schema; they
get the most care, not the least priority.

## 1. Login PIN pad

**Problem.** On a phone the keys are 56 px and the pad sits in the middle of the
screen as a small cluster, with dead space on either side and below. Hard to hit
with a thumb.

**Change.**

- `components/login/PinPad.tsx`: the pad fills the login column (up to 19 rem)
  with square keys of about 90 px, larger digits and a larger backspace icon,
  larger PIN dots.
- A short-screen rule (height 720 px or less) shrinks the pad so it still fits
  without scrolling on small and landscape phones.
- `app/login/page.tsx`: bigger avatar, and a proper tap target on *Not you?*.

**Done when.** The pad is easy to use one-handed on a 360 px wide phone, and
still looks right on the desktop layout beside the brand panel.

## 2. Mobile back navigation

**Problem.** Sheets and drawers behave like pages on a phone, but nothing writes
a history entry when they open (the only `history` call in the web app is a
`replaceState` on the products page). Pressing the system back button therefore
leaves the page, or closes the installed app.

**Change.**

- One shared hook (for example `lib/use-overlay-history.ts`) used by `Drawer`,
  `Modal` and `NavSheet` through `useOverlay`: opening an overlay pushes a
  history entry, back (a `popstate`) closes the top overlay, closing in code
  pops the entry it pushed. Stacked overlays close one at a time, top first.
- The unsaved-changes guard on form drawers must still run on back: back on a
  dirty form asks first, and cancelling the prompt stays on the form.
- Keep it working with the new bottom-nav and sheet navigation being tested.
  Adjust the hook to whatever shape that settles into rather than adding a
  second mechanism.
- The POS cart sheet gets the same treatment.

**Done when.** From any open sheet, drawer or dialog, back closes it and stays
on the page; back with nothing open behaves as normal. Reload with an overlay
open does not trap the user.

## 3. New-version refresh prompt

**Problem.** After a deploy, open tabs and the installed app keep running the
old build until someone reloads.

**Change.**

- Each build carries an id: the GitHub Actions workflow already tags the image
  with `github.sha`; pass it as a build argument (`NEXT_PUBLIC_BUILD_ID`) in
  `web-image.yml` and the Dockerfile, and have the web image serve it from
  `/version.json` (never cached, like `sw.js`).
- The app compares the id it was built with to `/version.json` on tab focus and
  on a slow timer, paused while hidden and while offline.
- On a mismatch, show a non-blocking "New version available. Refresh" prompt.
  It never reloads on its own, and never while a sale is being rung up or the
  sale outbox is sending (the cart is persisted, but the person should choose
  the moment).
- Local dev builds use `dev` and never prompt.

**Done when.** Deploying a new image makes an already-open tab offer a refresh
within a minute of regaining focus, and refreshing loads the new build.

## 4. Deletions

**Problem.** The API supports archive, restore and permanent delete for
products, customers, leads, contacts and employees, but the screens do not
expose all of it. Confirmed so far: customer permanent delete is wired in
`CustomerDetailDrawer`; leads have an Archived tab with restore but no permanent
delete; contacts have no archived view, no restore and no permanent delete
(`contactsApi.archive`, `restore` and `hardDelete` exist but nothing calls
them). Products and employees get checked in this patch.

**Change.**

- Contacts: an Active/Archived switch, *Archive*, *Restore*, and admin-only
  *Delete permanently* on archived rows, plus bulk archive and restore matching
  Leads.
- Leads: admin-only *Delete permanently* on the Archived tab, with the API's
  refusal for converted leads surfaced clearly.
- Products and employees: bring to the same pattern if missing.
- One shared confirm for permanent delete that says what will be lost and
  shows the API's refusal reason (history exists) instead of a generic error.

**Done when.** Every record type with an API delete has the same three steps on
screen: archive, restore, delete permanently (admin, archived only).

## 5. Leads activity log

**Problem.** A lead has one `notes` string and every edit overwrites it, so the
last conversation is lost. `followUpAt` is the only scheduling field, so dates
get forced just to keep a lead on the list.

**Change.**

- New `LeadActivity` model: lead, date, type (`CALL`, `VISIT`, `WHATSAPP`,
  `NOTE`), summary, optional next-step date, author. Additive migration; the
  existing `notes` text is copied in as the first activity per lead, then
  `notes` is left in place (no destructive change).
- Endpoints to add and list activities on a lead. Adding one with a next-step
  date updates `followUpAt`. Adding one without a date leaves it alone.
- `followUpAt` becomes genuinely optional in the form and the API.
- The leads table shows the latest activity (type, date, one line). The lead
  drawer shows the full history, newest first.
- `notifications/follow-up-reminder.service.ts` keeps reading `followUpAt`, so
  reminders keep working; check that leads with no date are simply skipped.

**Done when.** Logging a call never erases the previous one, a lead can exist
with no follow-up date, and reminders still fire for dated leads.

**As built.** Leads are an ongoing relationship, not a won/lost pipeline.
`LeadInteraction` (visit, call, WhatsApp, prices sent, other) holds the log;
status is Prospect, Customer or Dormant; follow-up is optional and set from
quick choices (tomorrow, this week, end of month, ...) or an exact date.
The migration moves each lead's `notes` into its first log entry, then drops
`notes`, `stage` and `expectedValue` (stage maps to status). Everyone with
Leads access sees every lead.

## 6. Partial and merged invoices

**Problem.** An invoice is either unpaid or paid; there is no way to take part
payment, and several invoices for one customer cannot be settled together.
Making another invoice can also affect an existing one.

**Shape.**

- Payments are the source of truth: `paid = sum(DocumentPayment)`. Add a
  `PARTIAL` status and a record-payment action that can be called repeatedly.
  Balance is `total - paid`; status is derived from it, never set by hand.
- A merged invoice is a new `MERGED` document type (or a flag) with `parentId`
  links: it references its child invoices and holds no line items of its own
  beyond a snapshot for printing.
- Paying the merged invoice allocates the money oldest-first across the
  children, as ordinary `DocumentPayment` rows on them. Paying a child directly
  reduces the merged balance. The merged invoice's status is derived from its
  children, so it cannot drift.
- Children are locked from edits while merged. An *Unmerge* action releases
  them and keeps the payment history. This is what stops one invoice
  affecting another.
- Customer ledger, receipts, the dashboard and eTIMS references must read paid
  amounts from `DocumentPayment`, so check each place that reads `paidAt`,
  `balanceLeft` or `balanceCollected` today.
- Audit every payment, merge and unmerge.

**Open questions to settle before coding.**

- Does a partial payment issue a receipt each time, or one on completion?
- Can an invoice that already took stock be merged, or only unpaid ones?
- Merging across different customers: not allowed (proposed).

**Done when.** Part payments can be recorded repeatedly with the status
following, a merged invoice can be paid once and the children show the right
balances, and unmerging restores them with history intact.

**As built, part 1 (part payments).** The shop does not give credit or hold
customers' money, so invoices are simply delivered goods waiting for payment.
`POST /documents/:id/payments` takes one or more cash/M-Pesa payments against an
invoice; paid so far is the sum of its `DocumentPayment` rows and the balance is
`total - paid`. A payment can never exceed the balance, and the invoice closes
itself (status PAID, receipt number issued) when the balance reaches zero.
"Part-paid" is shown, not stored: status stays INVOICED so no existing query
changes. An invoice with payments cannot be cancelled or marked paid the old
way. The old credit/ledger code is left in place, unused by this flow, to be
removed separately. 

**As built, part 2 (merged invoices).** A merged invoice is a `MERGED` document
(`mergedChildren` / `mergedIntoId` link it to the invoices it holds). It never
counts as a sale: the invoices inside stay INVOICED/PAID and are what reports
count, so nothing is double-counted. Only unpaid or part-paid invoices of the
same customer can be merged; stock is untouched. Its paid amount is the sum of
its invoices' payments. Paying it allocates the money oldest-first as ordinary
payments on each invoice (each closes itself with its receipt when settled);
paying one of the invoices directly lowers the merged balance. The invoices are
locked (no cancel, edit request, return or discount) until *Unmerge*, which
releases them with payments kept and cancels the merged document. Selecting
invoices on the Invoices screen offers *Merge selected*.

**Customer credit removed (follow-up).** The till, returns, approved edits,
customers and dashboard no longer create or use account balances, held credit,
change-as-credit or "leave balance owing". Mark paid is gone (use Record
payment). Database columns and ledger rows are kept so old history still shows;
an admin can zero a leftover balance with *Clear old balance*.

## 7. Live updates

**Problem.** Changing something in one place (taking a payment, ringing up a
sale) does not show up elsewhere until the page is reloaded. TanStack Query is
set up but only the POS uses it; about 80 files fetch by hand and nothing
connects one page's change to another page. There is no push channel.

**Change.**

- Migration (additive): `pava_notify_change()` and statement-level triggers on
  `Document`, `DocumentItem`, `DocumentPayment`, `DocumentEditRequest`, `Return`,
  `ReturnItem`, `Product`, `ProductFamily`, `InventoryBatch`, `InventoryMovement`,
  `InventoryReceipt`, `Customer`, `CustomerLedgerEntry`, `Contact`, `Lead`,
  `Expense`. Payload is the table name only.
- API `LiveModule`: a dedicated `LISTEN` connection, `GET /live/stream` (SSE),
  `PUT /live/subscriptions`, server-side live queries (the dashboard first),
  shared per role-and-permissions and only pushed when changed. See README,
  *Live updates*.
- Web: `lib/live.ts` (`useLive`, `useLiveChange`), `LiveConnection` mounted in
  the app layout, the dashboard driven by pushed results, and a `live` option on
  `useServerTable` wired into invoices, quotes, customers, contacts, products,
  inventory receipts and stock levels.
- The other hand-rolled pages can adopt `useLive` or `live` one at a time later.

**Rules.** A stream carries only what the person could fetch. An unchanged result
is never pushed again. Streaming never extends a session.

**Done when.** A payment taken on one device updates the dashboard and the
invoices list on another within about a second; restarting the API or Postgres
reconnects by itself and the screen catches up; idle sign-out still fires with a
dashboard open; no `LISTEN` connection goes through a pooler.

## 8. Dashboard fixes

**Problem.** The dashboard's numbers did not agree with each other or with the
Invoices screen: product revenue counted unpaid invoices and ignored the bill
discount, returns never reduced sales, recent sales used the wrong date for
converted quotes and showed part-paid invoices as unpaid, and trends set a
half-finished day or week against a finished one. It also loaded 180 days of
sales into memory on every refresh.

**Change.**

- `DashboardService.summary` aggregates in SQL (one pass per window, one for the
  daily chart) with the single definition of a sale in README, *Dashboard
  figures*. The response adds `returned`, `previous` and a 90-day `quarter`
  window to each sales figure, and `paid` and `date` to each recent sale.
- Equal-length comparison windows; the live query also re-works itself every
  five minutes so "the same time yesterday" stays right.
- Charts: the sales trend is bars (a day with net returns draws below the line);
  revenue by product is a ranked list with full names; payment mix uses
  category colours instead of status colours, and says how much was returned.
- Layout and type, in the spirit of a quiet billing dashboard: the headline
  figures are one card with hairline dividers (Today, 7 days, 30 days, Low
  stock), not four boxes. Labels are small, muted and uppercase; amounts are
  large and regular weight with a small muted "KSh"; numbers use the sans font
  with tabular figures instead of monospace. Each figure has a trend line
  (arrow, percentage, muted comparison) or a reason when there is nothing to
  compare with, and a thin sparkline for 7 and 30 days. Section cards lose the
  tinted icon chips and use a medium-weight title with a muted subtitle.
- Header: greeting at regular weight with the name in the accent colour, a
  small outlined "Live" tag (amber and a Reload button only when it is not
  live), and "Needs attention" as one slim row of plain links with no boxes
  inside boxes. The date shows only below `md`, where the top bar hides it.
  Recent sales show *Part-paid* and what is owing.

**Not done.** Money collected on part payments is still not in Today, 7d or 30d
until the invoice is fully paid; a "Collected today" figure would be its own item.
Returns against an unpaid invoice are not deducted anywhere.

**Done when.** The cards, chart header, payment mix and product revenue
reconcile on the same data; a sale then a part-return changes Today by the net
amount; a quote invoiced today is first in recent sales; two products with the
same first 14 characters are told apart.
