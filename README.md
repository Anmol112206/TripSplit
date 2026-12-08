# TripSplit

**TripSplit** is a collaborative, mobile-first multi-stop trip planner and tamper-resistant group expense ledger engineered for real-world group travel. It pairs an interactive Leaflet route planner, shared media/ticket vault, group polls, and opt-in mutual live meetup tracking with Postgres Row-Level Security (RLS), unanimous expense-deletion protection, exact integer-unit accounting, and bitmask dynamic programming for minimum-transfer settlements.

---

## Table of Contents

1. [Problem Statement](#problem-statement)
2. [Motivation and Objectives](#motivation-and-objectives)
3. [Solution Overview & Root-Cause Engineering](#solution-overview--root-cause-engineering)
4. [Evaluation Pillars: Security, Efficiency, Testing & Accessibility](#evaluation-pillars-security-efficiency-testing--accessibility)
5. [Architecture Diagram](#architecture-diagram)
6. [Technology Stack and Justification](#technology-stack-and-justification)
7. [Core Features](#core-features)
8. [Algorithms and Their Complexity](#algorithms-and-their-complexity)
9. [Setup and Execution Instructions](#setup-and-execution-instructions)
10. [Screenshots & UI Walkthrough](#screenshots--ui-walkthrough)
11. [Limitations and Future Improvements](#limitations-and-future-improvements)

---

## Problem Statement

Group travel breaks traditional expense-splitting tools along five failure points:

1. **Unfair Flat Splits:** Basic splitters charge every trip member equally regardless of whether someone joined halfway through the trip or left early.
2. **Unprotected Ledgers:** Any member in naive shared apps can silently edit or delete another person's expense—leading to accidental data loss or disputes.
3. **Too Many Settlement Transfers & Premature Balance Updates:** Groups settle individual bills instead of cancelling circular debts, and marking "paid" without payee verification corrupts balances.
4. **Fragmented Logistics & Privacy Risk:** Route stops, travel modes, shared tickets/photos, group votes, and meetup locations end up scattered across chat threads—while naive location trackers continuously store user GPS trails.
5. **Floating-Point Rounding Drift:** Using floating-point numbers (`number` decimals) for currency splits creates unaccounted paise/cents discrepancies where balances fail to sum to zero.

---

## Motivation and Objectives

TripSplit was built to combine **route coordination** and **cryptographically clean group accounting** in one offline-resilient web workspace without compromising privacy or payment compliance.

**Primary Objectives:**
- **Fair Eligibility-Aware Ledger:** Restrict default splits strictly to members eligible at the expense timestamp, with atomic before/after re-split previews when someone leaves early.
- **Consensus-Protected Transactions:** Enforce database-level RLS policies so shared expenses cannot be mutated or deleted unilaterally.
- **Global Minimum Settlements:** Cancel circular debts to guarantee the minimum possible number of bank/UPI transfers.
- **Privacy by Default:** Reveal payee UPI IDs only when paying, isolate shared vault media with signed URLs and per-member access lists, and enforce mutual, ephemeral (15-minute TTL, zero history) live location sharing.
- **Offline Continuity & Responsiveness:** Work seamlessly across `360px` phones and widescreen desktops, queue expenses in IndexedDB while offline, and run entirely in a Local Sandbox when backend keys are absent.

---

## Solution Overview & Root-Cause Engineering

Rather than patching symptoms in UI state alone, TripSplit enforces invariants at the database/domain boundary (`prisma/migrations/*` + `src/lib/money.ts` + `src/lib/dataService.ts`):

| Problem / Bug | Technical Root Cause | Permanent Solution Implemented |
| :--- | :--- | :--- |
| **Accidental or malicious deletion of others' expenses** | Client-side delete calls allowed any member to void/delete a shared row unilaterally. | Direct `DELETE` on `expenses` is blocked by Postgres RLS. `rpc_request_expense_change` + `evaluateChangeRequestStatus` (`requestType === 'void'`) require **unanimous approval from every involved member** (`affectedMemberIds`), never auto-pass after 24h, and immediately block deletion on any single rejection. |
| **Unfair charging of late joiners / early leavers** | Flat group splits ignored member join and exit timestamps. | `checkMemberEligibility(member, occurredAt)` compares expense timestamps against `eligibleFrom` and `leftAt`; UI defaults exclude ineligible members, and member exits trigger `computeLeaveResplitPreview` + transactional re-split in Postgres. |
| **Route Origin & Destination missing on initial map load** | Initial trip creation (`rpc_create_trip` / `sandboxApi.createTrip`) stored `lat: null, lng: null`; in dev `<StrictMode>`, React's double-invoke cancelled the first async `geocodePlaceOnce` call after `autoAttemptedRef` had already marked the Source stop attempted; single-provider Nominatim requests also hit burst throttling. | `createTrip` pre-geocodes `origin` and `destination` via `geocodePlaceWithTimeout`; [src/lib/geocode.ts](file:///c:/TripSplit/src/lib/geocode.ts) deduplicates `inFlightRequests` safely across `<StrictMode>` mounts with fast built-in hub lookup + Open-Meteo -> Photon -> Nominatim fallback; [RouteTab.tsx](file:///c:/TripSplit/src/features/trip/RouteTab.tsx) marks `autoAttemptedRef` only *after* resolution succeeds while `!cancelled` and tracks `coordsSignature` + `ResizeObserver`. |
| **Concurrent stop/travel-mode update errors** | Updating leg modes rapidly or concurrently without version awareness caused optimistic UI snap-back or stale `expectedVersion` conflicts. | `rpc_update_leg_mode` and `rpc_save_stop` enforce integer `version` concurrency control; `RouteTab` holds optimistic `localLegOverrides` until live bundle state catches up (`liveLeg.version >= ov.version`). |
| **Unverified payments & NPCI UPI intent compliance** | Auto-settling on sender "Mark Paid" lets unreceived transfers wipe balances; `upi://` intent buttons face NPCI Sept 2026 clause 7.9 restrictions on peer P2P flows. | Payments enter as `status = 'pending'` and only adjust ledgers after explicit payee `confirmed` action; Pay modal renders a browser-generated `qrcode` image (`bg-white` container for reliable scanning) plus copyable UPI ID/amount/name with zero `upi://` intent buttons. |
| **Live location privacy leakage** | Traditional trip trackers expose passive observers' queries or persist GPS history forever. | `202612070005_live_location_rls_fix` & `202612070008_fresh_mutual_location` enforce **mutual visibility in Postgres RLS**: `SELECT` succeeds only when the requester also has an active location row updated within the last **15 minutes**; toggling off, leaving, or closing the trip erases rows cleanly with no history table. |

---

## Evaluation Pillars: Security, Efficiency, Testing & Accessibility

### 1. Security
- **Row-Level Security (RLS) & `SECURITY DEFINER` RPCs:** Defined across 8 SQL migrations in `prisma/migrations/`. Direct mutations on `expenses`, `expense_shares`, `payments`, `audit_log`, and `change_requests` are denied; state changes execute exclusively inside validated PostgreSQL RPC functions (`rpc_create_trip`, `rpc_save_stop`, `rpc_update_leg_mode`, `rpc_add_expense`, `rpc_request_expense_change`, `rpc_vote_change_request`, `rpc_create_payment`, `rpc_resolve_payment`, etc.).
- **Immutable Audit Trail:** Every financial creation, edit, unanimous delete decision, admin override, and leave re-split appends an immutable row to `audit_log`.
- **Scoped Data & Masked PII:** Payee UPI IDs are masked in general member listings and revealed via `getPayeeUpi` only when initiating a payment. Vault files reside in a private Supabase `trip-vault` storage bucket accessed through short-lived signed URLs scoped by optional `allowed_member_ids`.
- **Environment Hygiene:** `.gitignore` excludes `.env`, `.env.local`, and `*.local` so database passwords (`DATABASE_URL` / `DIRECT_URL`) are never bundled into the client or committed to Git.

### 2. Efficiency
- **Zero-Drift Integer Math:** All currency values are parsed via `parseMoneyInputToMinor` into safe integers (`paise`/`cents`, or whole units for `JPY`) and never touch IEEE-754 floats during division or aggregation.
- **Exact Minimum Transfers:** Uses bitmask dynamic programming for `n <= 16` unsettled members and `O(n log n)` greedy settlement beyond `16`.
- **O(1) Middle-Stop Insertion:** Stops use floating-point midpoint `order_key` values (`(prev + next) / 2`), avoiding `O(n)` rewrites when inserting intermediate stops.
- **Code Splitting & Caching:** Vite splits heavy vendor bundles (`vendor-react`, `vendor-map`, `vendor-charts`, `vendor-supabase`), TanStack Query deduplicates trip bundle fetches synced by Supabase Realtime, and `geocode.ts` caches resolved coordinates plus in-flight requests.
- **Offline Resilience:** Expenses added offline persist in IndexedDB (`idb`) via `src/lib/offlineQueue.ts` and flush idempotently using client-generated `clientId` keys once connectivity returns.

### 3. Testing
- **Automated Test Suite (`vitest run`):** **23/23 passing tests** across two test suites:
  - `src/lib/money.test.ts` (**16 tests**): Exact decimal-to-minor-unit parsing (`INR`, `JPY`), zero-sum remainder rotation (`splitEqually`), `validateExactSplit`, eligibility boundary checks (late joiners, advance bookings, early leavers), `computeLeaveResplitPreview`, `calculateMemberLedgers`, bitmask DP cycle cancellation (`computeMinimumSettlement`), `analyzeExpenseChangeImpact`, and `evaluateChangeRequestStatus` (including unanimous `void` deletion lock, single-rejection blocking, and 24h edit/restore majority rule).
  - `src/lib/localSandbox.test.ts` (**7 tests**): End-to-end stateful flows covering trip creation with initial stops, email invite + auto-claim, solo vs shared deletion protection (unanimous approval & rejection lock), leave re-splitting, pending-then-confirmed payment settlement, quorum-gated poll route application, and mutual 15-minute live location privacy enforcement.
- **Static Verification:** Strict TypeScript checking (`npm run typecheck` via `tsc -b --noEmit`) and full production Vite compilation (`npm run build`).

### 4. Accessibility
- **Touch & Motor Ergonomics:** Primary controls, nav buttons, modal close buttons, and filters enforce `min-h-11` / `min-w-11` (`44px`) touch targets with `touch-action: manipulation`.
- **Semantic Landmarks & ARIA:** Modals declare `role="dialog"`, `aria-modal="true"`, and `aria-label`; error banners use `role="alert"`; navigation landmarks include descriptive `aria-label` attributes (`Desktop trip navigation`, `Trip sections`); all form controls pair explicitly with `<label htmlFor=...>`.
- **Keyboard & Contrast Hygiene:** Visible `focus-visible` teal focus rings across all buttons/inputs, high-contrast slate-on-white Prism Aurora cards (`#0f172a` text on `#ffffff` frosted surfaces), high-contrast white QR frame (`bg-white p-2`) for optical scanners, and `@media print` reset for clean black-on-white PDF statements.

---

## Architecture Diagram

```mermaid
flowchart TB
  subgraph Client["Browser Client (React 19 + TypeScript + Vite)"]
    UI["Feature Tabs (Route, Expenses, Balances, Group & Vault)"]
    State["TanStack Query Cache + Realtime Listener"]
    Domain["Domain Engine (money.ts: Integer Units, Eligibility, Bitmask DP)"]
    Offline["IndexedDB Queue (offlineQueue.ts)"]
    Geo["Geocoding Client (geocode.ts: Cache -> Open-Meteo -> Photon -> Nominatim)"]
    UI --> State
    UI --> Domain
    UI --> Offline
    UI --> Geo
  end

  subgraph Adapter["Data Abstraction Layer (dataService.ts)"]
    Router{"VITE_SUPABASE_ANON_KEY configured?"}
    Sandbox["Local Interactive Sandbox (localStorage + BroadcastChannel)"]
  end

  subgraph Cloud["Supabase Backend (PostgreSQL + Auth + Storage + Realtime)"]
    Auth["Supabase Auth (Email/Password & Guest Anonymous)"]
    RPC["PostgreSQL SECURITY DEFINER RPCs & Triggers"]
    RLS["Row-Level Security (Money Lock, Mutual Location TTL, Vault Allowlist)"]
    DB[("PostgreSQL Tables (trips, members, stops, legs, expenses, change_requests, audit_log)")]
    Bucket[("Private Storage Bucket (trip-vault & receipts)")]
    Auth --> RLS
    RPC --> DB
    RLS --> DB
  end

  Client --> Adapter
  Adapter --> Router
  Router -- "No / Sandbox Mode" --> Sandbox
  Router -- "Yes / Live Mode" --> RPC
  Router -- "Files & Receipts" --> Bucket
```

---

## Technology Stack and Justification

| Layer | Choice | Why Chosen |
| :--- | :--- | :--- |
| **UI Framework** | React 19 (`19.1.0`) + TypeScript (`5.8.3`) | Strict compile-time safety across money types, state machines, and RPC payloads. |
| **Build & Styling** | Vite (`6.3.5`) + Tailwind CSS v4 (`4.1.6`) | Fast HMR, vendor chunk splitting, utility-first responsive layout (`360px` to `1680px`), and crisp print styles. |
| **Data Synchronization** | TanStack Query (`5.76.1`) + Supabase Realtime | Declarative cache invalidation with multi-tab / multi-device live updates. |
| **Backend & Security** | Supabase (`@supabase/supabase-js` `2.49.4`) + PostgreSQL RLS | Enforces tamper-proof ledger rules, unanimous approval checks, and mutual location privacy directly in SQL. |
| **Schema Management** | Prisma CLI (`6.19.3`, `prisma/schema.prisma`) | Version-controlled SQL migrations (`0001`–`0008`), validation (`db:validate`), and reproducible deployment (`db:deploy`). |
| **Maps & Geocoding** | Leaflet (`1.9.4`) + OpenStreetMap Tiles + Open-Meteo/Photon/Nominatim | Lightweight, API-key-free interactive stop routing with offline list fallback and resilient geocoding. |
| **Analytics & UPI QR** | Chart.js (`4.4.9`) + `react-chartjs-2` (`5.3.0`) + `qrcode` (`1.5.4`) | Client-side spend visualizations and compliant offline/in-person UPI QR generation without external QR servers. |
| **Offline Persistence** | `idb` (`8.0.3`) | Reliable IndexedDB storage for queuing expenses on spotty mountain/highway networks. |
| **Testing** | Vitest (`3.1.3`) | Fast zero-config TypeScript test runner for financial invariants and sandbox integration flows. |

---

## Core Features

- **Trips & Email/Code Onboarding:** Create trips with origin, destination, start/end dates, multi-currency support (`INR`, `USD`, `EUR`, `GBP`, `JPY`, `THB`, `AED`, `SGD`), and optional budget caps; invite teammates via 6-character code, `/join/:code` URL, or email invite (direct add for registered users + `mailto:` link + automatic invite claiming upon sign-up).
- **Multi-Stop Route Planner & Live Map:** Drag-and-drop or arrow-button stop reordering, middle-stop insertion via fractional `order_key`, per-leg travel modes (`car`, `bus`, `train`, `flight`, `bike`, `walking`) with optimistic concurrency locking, color-coded Source/Stop/Destination markers, and automatic multi-provider geocoding.
- **Smart Expense Logging & Unanimous Delete Lock:** Quick-add sheet with smart defaults, eligibility awareness (late joiners / early leavers), equal & exact splits, fixed-cost markers, receipt uploads, "Question this" comment threads, and database-enforced unanimous acceptance for shared-expense deletion.
- **Balances, Minimum Settlements & Analytics:** Real-time net ledgers, circular-debt-cancelled settlement plan, UPI ID reveal-on-pay + QR scanner view, payee payment confirmation flow, WhatsApp settlement reminders (`wa.me`), CSV & print-ready PDF export, 80%/100% budget alerts, and Doughnut / Bar / Line spend charts.
- **Shared Media & Ticket Vault:** Upload trip tickets, PDFs, photos, or PNR text notes (`<= 5 MB`) visible to all members (or restricted by allow-list), attach to stops/legs, preserve unlinked bookings if stops are removed, and preview/download offline via `VaultViewerModal`.
- **In-Trip Polls, Rally Pins & Mutual Live Location:** Group polls with `>=50%` quorum check and 1-tap safe route application (`add_stop` / `set_leg_mode`), `"Meet Here"` countdown banners with quick replies, and opt-in mutual GPS sharing with automatic 15-minute expiry.

---

## Algorithms and Their Complexity

All financial algorithms live in [src/lib/money.ts](file:///c:/TripSplit/src/lib/money.ts).

1. **Deterministic Fair Remainder Rotation (`splitEqually`)**
   - Computes `base = floor(totalMinor / n)` and distributes `r = totalMinor % n` single minor units sequentially starting from `rotationFromKey(id) % n`. Ensures `sum(shares) === totalMinor` strictly.
   - **Complexity:** `O(n)` time, `O(n)` space for `n` split participants.

2. **Member Eligibility & Early-Leave Re-Split (`checkMemberEligibility`, `computeLeaveResplitPreview`)**
   - Evaluates `occurredAt` against `[eligibleFrom, leftAt]` in `O(1)`. Re-splitting after an exit scans `E` active expenses after `leftAt` across `k` remaining participants.
   - **Complexity:** `O(E * k)` time, `O(E * k)` space.

3. **Live Net Ledger Calculation (`calculateMemberLedgers`)**
   - Single-pass hash map aggregation over `M` members, `E` active expenses (with `S` total shares), and `P` confirmed payments:
     `balance = paid - consumed + paymentsSent - paymentsReceived`
   - **Complexity:** `O(M + S + P)` time, `O(M)` space.

4. **Optimal Minimum-Transfer Settlement (`computeMinimumSettlement`)**
   - Filters to `n` non-zero balances (`sum === 0`) and partitions them into the maximum number of disjoint zero-sum subsets (`maxGroups`), proving the theoretical minimum number of transfers: `n - maxGroups`.
   - For **`n <= 16`**: Precomputes subset sums via LSB recurrence (`O(2^n)`), then runs bitmask DP over zero-sum submasks containing the mask's lowest set bit (`O(3^n)` worst case; instant in practice for group sizes `<= 16`), followed by greedy debtor-creditor matching per subset (`O(k log k)` per subgroup).
   - For **`n > 16`**: Falls back directly to `settleGroupGreedy`, repeatedly matching the largest debtor and creditor (`O(n^2 log n)` worst case / `O(n log n)` with heaps).

5. **Consequence-Aware Expense Impact & Quorum Evaluation (`analyzeExpenseChangeImpact`, `evaluateChangeRequestStatus`)**
   - Compares pre- and post-edit net balance deltas per involved member to isolate `worseOffMemberIds`. Enforces unanimous acceptance on `void` (delete) requests and worse-off consent (or 24h post-creation majority) on `edit`/`restore` requests.
   - **Complexity:** `O(k + V)` time for `k` affected members and `V` recorded votes.

---

## Setup and Execution Instructions

### Prerequisites
- **Node.js** `>= 18` and **npm**
- A **Supabase** project (optional if running purely in Local Sandbox mode)

### 1. Clone and Install Dependencies
```bash
git clone <your-repo-url>
cd TripSplit
npm install
```

### 2. Configure Environment Variables
Reference [.env.example](file:///c:/TripSplit/.env.example) to set up your environment files:

- **`.env.local`** *(Frontend Vite client — public Supabase URL & anon key only)*:
  ```env
  VITE_SUPABASE_URL=https://phzwjqjxraqarclzkwya.supabase.co
  VITE_SUPABASE_ANON_KEY=your-public-anon-key
  ```
- **`.env`** *(Prisma CLI only — never commit or expose to Vite)*:
  ```env
  DATABASE_URL="postgresql://postgres.phzwjqjxraqarclzkwya:YOUR_DB_PASSWORD@aws-0-ap-south-1.pooler.supabase.com:6543/postgres?pgbouncer=true"
  DIRECT_URL="postgresql://postgres.phzwjqjxraqarclzkwya:YOUR_DB_PASSWORD@aws-0-ap-south-1.pooler.supabase.com:5432/postgres"
  ```

*(Note: Leaving `VITE_SUPABASE_ANON_KEY` unset automatically enables the built-in **Local Sandbox** mode backed by `localStorage` + `BroadcastChannel` for instant multi-persona testing without a backend.)*

### 3. Deploy Database Schema & Configure Auth (Live Mode)
```bash
npm run db:validate
npm run db:deploy
```
Optional database checks:
```bash
npm run db:status
npm run db:studio
```
In **Supabase Dashboard -> Authentication**:
- Enable **Email** provider (disable **Confirm email** during development if testing rapid sign-ups) and **Anonymous Sign-Ins**.
- Under **URL Configuration**, add your local (`http://localhost:5173`) and production URLs to **Site URL** / **Redirect URLs**.

### 4. Verify & Run Locally
```bash
npm run typecheck   # Strict TypeScript validation (tsc -b --noEmit)
npm test            # Run all 23 Vitest tests (money + sandbox integration)
npm run build       # Build production bundle into dist/
npm run dev         # Start local Vite dev server (http://localhost:5173)
```

### 5. Deploying to Vercel
Add `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` in **Vercel -> Project Settings -> Environment Variables** (Vite embeds `VITE_*` variables at build time), then trigger a **Redeploy**. `vercel.json` handles SPA route rewrites (`/join/:code`, etc.).

---

## Screenshots & UI Walkthrough

TripSplit features a bright **Prism White Aurora** glass interface designed cleanly for both `360px` mobile screens (with sticky bottom navigation) and widescreen desktops (with persistent Trip Summary sidebar):

| View | Module | Key Interactive Elements Visible |
| :--- | :--- | :--- |
| **Auth & Sandbox Entry** | `src/features/auth/AuthScreen.tsx` | Aurora prism hero showcase highlighting Unanimous Delete Lock, UPI QR & Vault; Email/Password tabs, Guest sign-in, and one-click Local Sandbox fallback. |
| **Trips Dashboard** | `src/features/trips/TripsHome.tsx` | Full-width hero action banner, Create Trip & Join by Code modals, Copy Rajasthan Demo Trip action, and trip cards with tri-gradient accents and join codes. |
| **Route & Live Map** | `src/features/trip/RouteTab.tsx` | Synchronized Leaflet map (`1. Source` emerald pin, `2. Destination` pink pin, dashed polyline, `coordsSignature` auto-fit), drag/arrow stop reordering, per-leg travel-mode pills, and stop/leg vault links. |
| **Expenses & Delete Lock** | `src/features/trip/ExpensesTab.tsx` | Spend KPI strip (`Trip Spend`, `You Paid`, `Your Share`), eligibility-aware split selector, Deletion Protection banner, receipt lightbox & Question thread modal, and Unanimous Delete Request modal. |
| **Balances, UPI QR & Analytics** | `src/features/trip/BalancesTab.tsx` | Live Net Balances, Bitmask-DP Minimum Transfers list, WhatsApp reminder links, Pay modal with masked UPI reveal + QR code, Incoming tracker, 80%/100% Budget progress bar, and Chart.js breakdown. |
| **Trust, Media Vault, Polls & Rally** | `src/features/trip/GroupTab.tsx` | Expense Change Requests + Immutable `audit_log`, Shared Media & Ticket Vault with `VaultViewerModal`, Quorum Polls, `"Meet Here"` Rally Pins, and Mutual Live Location map. |

*(To attach static captures in your repository, save `.png` screenshots under `docs/screenshots/` and embed them here with standard Markdown image links.)*

---

## Limitations and Future Improvements

- **Foreground-Only Web Live Location:** Standard browser APIs (`navigator.geolocation.watchPosition`) cannot reliably track GPS coordinates or push alerts when a browser tab or PWA is closed; the UI communicates this limitation explicitly inside the Rally & Map view.
- **Greedy Settlement Beyond 16 Unsettled Members:** While `<= 16` unsettled members receive guaranteed globally optimal bitmask-DP partitioning (`O(3^n)`), larger groups switch to greedy debtor-creditor matching (`settleGroupGreedy`) to keep browser computation instantaneous.
- **No Live Exchange Rate Conversions:** Each trip operates cleanly in a single selected currency (`INR`, `USD`, `EUR`, etc.) with exact integer minor units rather than cross-currency FX spreads.
- **Future Enhancements:**
  - Server-side Edge Function / Web Push notifications for pending expense delete approvals, incoming payments, and rally pins.
  - Optional per-expense currency conversion locked at transaction timestamp.
  - Receipt OCR extraction to pre-fill amount, date, and line-item exact splits automatically.
  - Playwright E2E regression suite running against an ephemeral local/test Supabase instance in CI.
