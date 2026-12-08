# TripSplit

**TripSplit** is a collaborative, mobile-first multi-stop trip planner and tamper-resistant group expense ledger engineered for real-world group travel. It combines an interactive Leaflet route planner, shared media/ticket vault, group polls, and opt-in mutual live location tracking with Postgres Row-Level Security (RLS), unanimous shared-expense deletion protection, integer minor-unit accounting, and bitmask dynamic programming for minimum-transfer settlements.

---

## Table of Contents

1. [Chosen Vertical & Domain Focus](#chosen-vertical--domain-focus)
2. [Problem Statement & Alignment](#problem-statement--alignment)
3. [Motivation and Objectives](#motivation-and-objectives)
4. [Solution Overview & Root-Cause Engineering](#solution-overview--root-cause-engineering)
5. [Evaluation Criteria: Code Quality, Security, Efficiency, Testing & Accessibility](#evaluation-criteria-code-quality-security-efficiency-testing--accessibility)
6. [Architecture Diagram](#architecture-diagram)
7. [Data Model Diagram](#data-model-diagram)
8. [Deployment Diagram](#deployment-diagram)
9. [Technology Stack and Justification](#technology-stack-and-justification)
10. [Core & Extra Features](#core--extra-features)
11. [Approach, Logic & Complete Workflow](#approach-logic--complete-workflow)
12. [Assumptions Made](#assumptions-made)
13. [Algorithms and Their Complexity](#algorithms-and-their-complexity)
14. [API & PostgreSQL RPC Reference](#api--postgresql-rpc-reference)
15. [Error Handling & Failure Modes](#error-handling--failure-modes)
16. [Project Folder Structure](#project-folder-structure)
17. [Setup and Execution Instructions](#setup-and-execution-instructions)
18. [Screenshots & UI Walkthrough](#screenshots--ui-walkthrough)
19. [Limitations and Future Improvements](#limitations-and-future-improvements)

---

## Chosen Vertical & Domain Focus

**Vertical:** **Consumer FinTech × TravelTech (Collaborative Group Travel & Shared Financial Ledger Management)**

Multi-day group travel sits at the intersection of two messy real-world workflows:
1. **Dynamic Group Coordination:** Stops change mid-trip, travel legs switch between car/train/flight, members join late or leave early, and tickets/PNRs/photos need instant access without digging through chat threads.
2. **Ad-Hoc Peer-to-Peer Accounting:** Unlike recurring household roommates, travel groups handle high transaction velocity on spotty highway/mountain networks, uneven attendance windows, shared advance bookings, dispute risks over deleted bills, and India UPI payment verification constraints.

TripSplit treats group trip finance and route coordination as a **single transactional domain**, ensuring itinerary state, shared booking files, and group ledger balances stay consistent and tamper-resistant.

---

## Problem Statement & Alignment

Group travel breaks traditional expense-splitting apps along five concrete failure points:

1. **Unfair Flat Splits:** Naive splitters bill every group member equally even when someone joined on Day 4 or exited early.
2. **Unprotected Shared Ledgers:** Standard tools allow any member to silently edit or delete another member's transactions, causing disputes or accidental data loss.
3. **Excess Transfers & Premature Settlement:** Settling bill-by-bill creates redundant bank/UPI transfers, while trusting sender-side "Mark Paid" clicks without payee verification corrupts balances.
4. **Fragmented Logistics & Location Privacy Risk:** Stops, travel modes, tickets/photos, polls, and meetup spots end up buried in chat threads—while typical live trackers store permanent GPS trails or let passive users spy without sharing back.
5. **Floating-Point Rounding Drift:** Computing currency splits with IEEE-754 decimal floats leaves lingering paise/cent mismatches where group ledgers fail to sum to `0`.

### Problem Statement Alignment Matrix

| Stated Problem Pain Point | Direct TripSplit Capability | Verification in Codebase |
| :--- | :--- | :--- |
| **Late joiners & early leavers unfairly charged** | Timestamp eligibility windows (`eligibleFrom`, `leftAt`) + automatic early-exit re-split preview | `checkMemberEligibility`, `computeLeaveResplitPreview` ([money.ts](file:///c:/TripSplit/src/lib/money.ts)) |
| **Deliberate or mistaken deletion of others' expenses** | Database-locked ledger (`DELETE` blocked by RLS) + unanimous approval required for shared expense deletion | `202612070007_unanimous_delete_protection`, `evaluateChangeRequestStatus` |
| **Confusing multi-person debts & fake "Mark Paid" clicks** | Exact bitmask-DP transfer minimization + pending payment state confirmed strictly by payee | `computeMinimumSettlement`, `rpc_create_payment`, `rpc_resolve_payment` |
| **Scattered tickets, route changes & risky GPS tracking** | Shared Media Vault (`trip-vault`), route-linked polls (`>=50%` quorum), Leaflet map + 15-min mutual GPS | [RouteTab.tsx](file:///c:/TripSplit/src/features/trip/RouteTab.tsx), [GroupTab.tsx](file:///c:/TripSplit/src/features/trip/GroupTab.tsx), `202612070008_fresh_mutual_location` |
| **Rounding errors & offline highway dropouts** | Integer minor units + deterministic remainder rotation + IndexedDB offline queue | `splitEqually`, [offlineQueue.ts](file:///c:/TripSplit/src/lib/offlineQueue.ts) |

---

## Motivation and Objectives

TripSplit unifies **itinerary coordination**, **shared booking media**, and **cryptographically clean group accounting** in one responsive, offline-capable web workspace.

**Core Objectives:**
- **Fair Eligibility-Aware Billing:** Restrict default splits to members eligible at the expense timestamp, with atomic before/after re-split previews upon early exit.
- **Database-Enforced Consensus:** Protect every shared expense with Postgres RLS and require unanimous member acceptance for deletion (`void`).
- **Provably Minimal Transfers:** Partition debts via bitmask dynamic programming to guarantee the minimum possible transfer count.
- **Privacy by Design:** Mask UPI IDs until checkout, gate vault media with signed URLs and allow-lists, and enforce mutual, ephemeral (15-minute TTL, zero history) live GPS sharing.
- **Zero-Barrier Resilience:** Support `360px` phones through `1680px` desktops, queue offline expenses in IndexedDB, and include an instant Local Sandbox mode when Supabase keys are absent.

---

## Solution Overview & Root-Cause Engineering

Every edge case in TripSplit is solved at the schema/domain layer rather than with brittle UI-only checks:

| Issue / Failure Mode | Technical Root Cause | Permanent Solution Implemented |
| :--- | :--- | :--- |
| **Deleting another member's or shared expense unilaterally** | Direct client deletes allowed any participant to drop or void shared expenses. | Direct `DELETE` on `expenses` is blocked by Postgres RLS. `rpc_request_expense_change` + `evaluateChangeRequestStatus` (`requestType === 'void'`) enforce **unanimous approval from all `affectedMemberIds`**, never auto-pass after 24h, and immediately block deletion on any rejection (`202612070007_unanimous_delete_protection`). |
| **Wrong members billed (late joiners / early leavers)** | Flat splits ignored join and exit windows. | `checkMemberEligibility(member, occurredAt)` bounds splits between `eligibleFrom` and `leftAt`; early exits generate a live re-split preview (`computeLeaveResplitPreview`) and apply atomically in Postgres while preserving `adminOverride` history. |
| **Origin & Destination not appearing on Route Map + React `StrictMode` race** | `rpc_create_trip` initialized stops with `lat: null, lng: null`; React 19 `<StrictMode>` cleaned up Effect 1 while awaiting Nominatim after `autoAttemptedRef` already locked the first stop; single-provider Nominatim throttled rapid bursts. | `dataService.createTrip` pre-geocodes `origin` and `destination` via `geocodePlaceWithTimeout`; [src/lib/geocode.ts](file:///c:/TripSplit/src/lib/geocode.ts) deduplicates `inFlightRequests` cleanly across StrictMode remounts with built-in city hubs + Open-Meteo -> Photon -> Nominatim fallback; [RouteTab.tsx](file:///c:/TripSplit/src/features/trip/RouteTab.tsx) marks `autoAttemptedRef` only after valid resolution and tracks `coordsSignature` + `ResizeObserver`. |
| **Stale concurrent travel-mode or stop updates** | Rapid clicks or concurrent updates overwrote leg modes or triggered false version conflicts. | `rpc_update_leg_mode` and `rpc_save_stop` enforce integer `version` locking; `RouteTab` holds optimistic `localLegOverrides` reconciled cleanly against `liveLeg.version >= ov.version`. |
| **Demo & member UPI QR not displaying or unverified payouts** | `rpc_seed_demo_trip` populated masked labels without `member_upi_profiles` rows for seeded teammates; unconfirmed payments distorted ledgers. | Added `202612080009_demo_upi_profiles` migration so every payee exposes UPI securely via `rpc_get_payee_upi` only inside the Pay modal; payments stay `pending` until confirmed by payee, using browser QR codes (`qrcode`) without `upi://` intent buttons (NPCI clause 7.9). |
| **Live location spying / permanent GPS history** | Permissive table queries allowed non-sharers to view locations or kept historical coordinates. | `202612070005_live_location_rls_fix` & `202612070008_fresh_mutual_location` enforce **mutual visibility in Postgres RLS**: `SELECT` succeeds only if the viewer also has a live row updated within **15 minutes**; toggle-off, member leave, or trip close deletes rows immediately. |

---

## Evaluation Criteria: Code Quality, Security, Efficiency, Testing & Accessibility

### 1. Code Quality (Structure, Readability & Maintainability)
- **Modular Feature-Sliced Organization:** UI screens live inside cohesive feature boundaries (`src/features/auth/`, `src/features/trips/`, `src/features/trip/`), completely separated from pure business rules (`src/lib/money.ts`, `src/lib/export.ts`, `src/lib/geocode.ts`), persistence adapters (`src/lib/dataService.ts`, `src/lib/offlineQueue.ts`), and shared primitives (`src/components/ui.tsx`).
- **Unified Dual-Mode Adapter (`dataService.ts`):** Every tab invokes one clean, typed service API (`TripBundle`, `AppUser`) without branching on Supabase SQL vs. local sandbox storage inside components—making UI modules readable and trivial to swap or test.
- **Strict Type Safety & Zero Duplicated Math:** Shared domain contracts in [src/types/domain.ts](file:///c:/TripSplit/src/types/domain.ts) pass strict `tsc -b --noEmit` with zero errors. All parsing, eligibility checks, re-splits, balance equations, and consensus votes are centralized in pure functions with concise JSDoc comments (`splitEqually`, `computeMinimumSettlement`, `evaluateChangeRequestStatus`).
- **Predictable Performance & Maintainable Primitives:** Constant option objects (`BAR_CHART_OPTIONS`, `LINE_CHART_OPTIONS`, `CATEGORIES`) avoid render churn, shared UI components (`Modal`, `Button`, `Card`, `Badge`, `ErrorState`, `InputLabel`) enforce uniform styling and ARIA guarantees across every modal and view, and schema updates follow ordered immutable Prisma SQL migrations (`0001`–`0009`).

### 2. Security
- **Postgres RLS & `SECURITY DEFINER` RPCs:** Deployed across 9 SQL migrations (`prisma/migrations/`). Direct table mutations on `expenses`, `expense_shares`, `payments`, `change_requests`, and `audit_log` are denied by RLS; state transitions execute inside validated PostgreSQL RPC functions.
- **CSV Formula Injection Defense (`CWE-1236`):** `csvEscape` in [src/lib/export.ts](file:///c:/TripSplit/src/lib/export.ts) prefixes formula triggers (`=`, `+`, `@`, `\t`, `\r`, and non-numeric `-` values) with `'`, while preserving valid negative currency decimals.
- **Input Clamping & Bounds Checking:** [src/lib/geocode.ts](file:///c:/TripSplit/src/lib/geocode.ts) caps query length (`<= 120` chars) and verifies `lat` in `[-90, 90]` and `lng` in `[-180, 180]`.
- **Masked PII, Signed URL Safety & Private Media:** Payee UPI IDs stay masked everywhere outside `rpc_get_payee_upi`; shared files live in private Supabase Storage (`trip-vault`) served via short-lived signed URLs filtered by optional `allowed_member_ids`, and [VaultViewerModal.tsx](file:///c:/TripSplit/src/features/trip/VaultViewerModal.tsx) validates `isSafePreviewUrl` (`https://`, `blob:`, or `data:image/`) before rendering media.
- **HTTP Security Headers & Credential Hygiene:** [vercel.json](file:///c:/TripSplit/vercel.json) enforces `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, `Referrer-Policy: strict-origin-when-cross-origin`, and `Permissions-Policy: camera=(), microphone=(), geolocation=(self)`. `.gitignore` excludes `.env`, `.env.local`, `coverage/`, and `*.local`.

### 3. Efficiency
- **Integer Minor-Unit Accounting:** Amounts parse strictly to safe integers (`paise`/`cents`, `1` unit for `JPY`) with zero floating-point drift.
- **Bitmask DP + Greedy Fallback:** Optimal zero-sum subset partitioning for `n <= 16` unsettled members (`O(3^n)` via submask iteration) and `settleGroupGreedy` for `n > 16`.
- **O(1) Middle-Stop Insertion:** Fractional `order_key` midpoints insert stops without re-indexing siblings.
- **Dynamic Code Splitting (`React.lazy`):** Heavy tabs (`TripsHome`, `TripShell`, `RouteTab`, `ExpensesTab`, `BalancesTab`, `GroupTab`) and vendor libraries (`vendor-react`, `vendor-map`, `vendor-charts`, `vendor-supabase`) split cleanly, reducing the main app entry chunk to **`304.34 kB` (`92.73 kB` gzipped)**.
- **Offline Sync & Deduplication:** IndexedDB (`idb`) queues expenses offline with idempotent `clientId` keys, TanStack Query deduplicates fetches alongside Supabase Realtime subscriptions, and `geocode.ts` caches resolved locations plus concurrent requests.

### 4. Testing & CI Pipeline
- **Automated CI (`.github/workflows/ci.yml`):** Runs `npm run db:validate`, `npm run typecheck`, `npm run test:coverage`, and `npm run build` on every push and pull request targeting `main`.
- **42/42 Automated Tests Passing Across 10 Test Suites (`vitest run --coverage`):**
  - `src/lib/money.test.ts` (**16 tests**, `100%` function coverage): Currency minor-unit parsing/formatting, remainder rotation invariants, exact split validation, eligibility boundaries, early-leave re-split previews, zero-sum ledgers, bitmask DP cycle cancellation, and unanimous `void` vs 24h `edit` rules.
  - `src/lib/localSandbox.test.ts` (**7 tests**): Full multi-user sandbox workflows (trip creation, email invites + auto-claim, solo vs shared delete protection, member leave re-split, payment confirmation gating, poll route execution, and mutual 15-minute live location privacy).
  - `src/lib/geocode.test.ts` (**5 tests**, `96.69%` line coverage, `100%` functions): Empty-input handling, hub + comma-region matching, StrictMode concurrent deduplication, `Open-Meteo -> Photon -> Nominatim` fallback with bounds validation, and timeout safety.
  - `src/lib/export.test.ts` (**3 tests**, `81.25%` line coverage): CSV formula-injection (`CWE-1236`) sanitization, negative balance preservation, full ledger CSV formatting, and WhatsApp reminder/rally deep links.
  - `src/lib/offlineQueue.test.ts` (**1 test**, `90.62%` line coverage): IndexedDB expense queue persistence, per-trip filtering, error tracking, and synced-item removal.
  - `src/lib/dataService.test.ts` (**2 tests**): `toError` normalization and automatic origin/destination geocoding during `createTrip`.
  - `src/components/ui.test.tsx` (**4 tests**, `81.51%` UI primitive coverage): `Modal` `Escape` dismissal, backdrop click, `Tab` focus trapping, focus restoration, `aria-labelledby`, scroll lock, `Button` loading disabled state, `ErrorState` `alert` role, and `Badge`.
  - `src/features/trip/ExpensesTab.test.tsx` (**2 tests**): KPI strip rendering, Deletion Protection banner, unanimous delete-request modal lock, late-joiner default exclusion, and exact-split discrepancy feedback.
  - `src/features/trip/RouteTab.test.tsx` (**1 test**): Automatic origin/destination geocoding persistence on mount and optimistic travel-mode updates (`Train`).
  - `src/features/trip/VaultViewerModal.test.tsx` (**1 test**): Blocking unsafe `javascript:` preview URLs while rendering validated signed `https://` URLs.
- **Verified Live Localhost Browser Pass:** Verified end-to-end across desktop (`1440x900`) and mobile (`390x844`) viewports with zero uncaught console or page errors.

#### Latest Verified Check & Coverage Output

| Check Command | Scope | Result |
| :--- | :--- | :--- |
| `npm run db:validate` | Prisma schema validation (`prisma/schema.prisma`) | **Passed** (`The schema at prisma\schema.prisma is valid`) |
| `npm run typecheck` | Strict TypeScript check (`tsc -b --noEmit`) | **Passed** (0 errors) |
| `npm run test:coverage` | All unit, sandbox, service, UI & a11y suites (`vitest run --coverage`) | **Passed** (**10/10 files**, **42/42 tests**) |
| `npm run build` | Typecheck + Vite production build (`tsc -b && vite build`) | **Passed** (`1792 modules`, `index-DrsKqsa9.js` `304.34 kB` / `92.73 kB` gzip) |

```text
 RUN  v3.2.7 C:/TripSplit
      Coverage enabled with v8

 ✓ src/lib/geocode.test.ts (5 tests) 121ms
 ✓ src/lib/localSandbox.test.ts (7 tests) 85ms
 ✓ src/lib/money.test.ts (16 tests) 58ms
 ✓ src/lib/export.test.ts (3 tests) 55ms
 ✓ src/lib/offlineQueue.test.ts (1 test) 9ms
 ✓ src/lib/dataService.test.ts (2 tests) 15ms
 ✓ src/features/trip/VaultViewerModal.test.tsx (1 test) 221ms
 ✓ src/components/ui.test.tsx (4 tests) 612ms
 ✓ src/features/trip/RouteTab.test.tsx (1 test) 900ms
 ✓ src/features/trip/ExpensesTab.test.tsx (2 tests) 1016ms

 Test Files  10 passed (10)
      Tests  42 passed (42)

 % Coverage report from v8
------------------|---------|----------|---------|---------|--------------------
File              | % Stmts | % Branch | % Funcs | % Lines | Uncovered Line #s
------------------|---------|----------|---------|---------|--------------------
All files         |    54.2 |    68.25 |      50 |    54.2 |
 components       |   81.51 |    83.87 |      80 |   81.51 |
  ui.tsx          |   81.51 |    83.87 |      80 |   81.51 | ...186-194,197-202
 lib              |   52.73 |    67.27 |   47.79 |   52.73 |
  dataService.ts  |    10.1 |    19.56 |    7.69 |    10.1 | ...-1430,1433-1442
  export.ts       |   81.25 |       60 |      80 |   81.25 | 103-116,122-131
  geocode.ts      |   96.69 |    66.66 |     100 |   96.69 | ...154,168,171-172
  localSandbox.ts |    65.5 |     66.5 |   59.61 |    65.5 | ...-1982,2008-2012
  money.ts        |   87.09 |    84.31 |     100 |   87.09 | ...682-683,698-699
  offlineQueue.ts |   90.62 |     87.5 |   83.33 |   90.62 | 33-35
  supabase.ts     |      95 |        0 |     100 |      95 | 24
------------------|---------|----------|---------|---------|--------------------
```

### 5. Accessibility
- **Skip Links & Live Announcements:** [TripsHome.tsx](file:///c:/TripSplit/src/features/trips/TripsHome.tsx) and [TripShell.tsx](file:///c:/TripSplit/src/features/trip/TripShell.tsx) include `sr-only focus:not-sr-only` skip-to-content navigation links; status notices in [ExpensesTab.tsx](file:///c:/TripSplit/src/features/trip/ExpensesTab.tsx) use `role="status" aria-live="polite"`.
- **44px Minimum Touch Targets:** Buttons, tabs, filters, and modal close icons use `min-h-11` / `min-w-11` with `touch-action: manipulation`.
- **Accessible Focus-Trapped Modals (`Modal` in [src/components/ui.tsx](file:///c:/TripSplit/src/components/ui.tsx)):** Full `Escape`-key dismissal, outside-backdrop dismissal, `Tab`/`Shift+Tab` focus trapping, focus restoration to the triggering element on close, body scroll lock, and `aria-labelledby` heading bindings.
- **Semantic Landmarks, Contrast & Print:** Uses `<header>`, `<main>`, `<nav aria-label="...">`, `role="dialog"`, `aria-modal="true"`, `role="alert"`, explicit `<label htmlFor=...>`, crisp white Prism Aurora surface contrast (`#0f172a` text on `#ffffff`), white QR scanner padding (`bg-white p-2`), and `@media print` paper styles.

---

## Architecture Diagram

```mermaid
flowchart TB
  subgraph Client["Browser Client (React 19 + TypeScript + Vite Lazy Chunks)"]
    Shell["App & TripShell (Lazy Routes & Tabs)"]
    Domain["Domain Logic (money.ts: Integer Units, Eligibility, Bitmask DP)"]
    Export["Export & Sanitization (export.ts: CSV CWE-1236 Guard, WhatsApp URLs)"]
    Geo["Geocoder (geocode.ts: Cache -> Open-Meteo -> Photon -> Nominatim)"]
    Offline["Offline Queue (offlineQueue.ts -> IndexedDB)"]
    Query["TanStack Query + Realtime Listener"]
    Shell --> Query
    Shell --> Domain
    Shell --> Export
    Shell --> Geo
    Shell --> Offline
  end

  subgraph Adapter["Data Service Abstraction (dataService.ts)"]
    Switch{"Supabase Configured?"}
    Sandbox["Local Sandbox Engine (localStorage + BroadcastChannel)"]
  end

  subgraph Supabase["Supabase Cloud Backend"]
    Auth["Supabase Auth (Email/Password & Guest Anonymous)"]
    RPC["PostgreSQL SECURITY DEFINER RPCs (27 Functions)"]
    RLS["Row-Level Security Policies (9 Prisma Migrations)"]
    DB[("PostgreSQL Ledger & Route DB")]
    Storage[("Private Storage Bucket: trip-vault & receipts")]
    Realtime["Supabase Realtime (postgres_changes)"]
    Auth --> RLS
    RPC --> DB
    RLS --> DB
    DB --> Realtime
  end

  Client --> Adapter
  Adapter --> Switch
  Switch -- "No (Sandbox)" --> Sandbox
  Switch -- "Yes (Live)" --> RPC
  Switch -- "Media & Signed URLs" --> Storage
  Realtime --> Query
```

---

## Data Model Diagram

```mermaid
erDiagram
  TRIPS ||--o{ MEMBERS : has
  TRIPS ||--o{ TRIP_INVITES : issues
  TRIPS ||--o{ STOPS : contains
  TRIPS ||--o{ LEGS : connects
  TRIPS ||--o{ EXPENSES : tracks
  TRIPS ||--o{ CHANGE_REQUESTS : governs
  TRIPS ||--o{ PAYMENTS : settles
  TRIPS ||--o{ COMMENTS : holds
  TRIPS ||--o{ AUDIT_LOG : records
  TRIPS ||--o{ ATTACHMENTS : stores
  TRIPS ||--o{ POLLS : runs
  TRIPS ||--o{ RALLY_PINS : coordinates
  TRIPS ||--o{ LIVE_LOCATIONS : broadcasts

  MEMBERS ||--o| MEMBER_UPI_PROFILES : owns
  MEMBERS ||--o| LIVE_LOCATIONS : shares
  MEMBERS ||--o{ EXPENSES : pays
  MEMBERS ||--o{ EXPENSE_SHARES : owes
  MEMBERS ||--o{ CHANGE_REQUESTS : requests
  MEMBERS ||--o{ CHANGE_REQUEST_APPROVALS : votes
  MEMBERS ||--o{ PAYMENTS : transfers
  MEMBERS ||--o{ COMMENTS : writes
  MEMBERS ||--o{ ATTACHMENTS : uploads
  MEMBERS ||--o{ POLL_VOTES : casts
  MEMBERS ||--o{ RALLY_RESPONSES : replies

  STOPS ||--o{ LEGS : routes
  STOPS ||--o{ ATTACHMENTS : links_to_stop
  LEGS ||--o{ ATTACHMENTS : links_to_leg

  EXPENSES ||--o{ EXPENSE_SHARES : split_into
  EXPENSES ||--o{ CHANGE_REQUESTS : audited_by
  EXPENSES ||--o{ COMMENTS : discussed_in
  CHANGE_REQUESTS ||--o{ CHANGE_REQUEST_APPROVALS : collected_in

  POLLS ||--o{ POLL_OPTIONS : offers
  POLLS ||--o{ POLL_VOTES : gathers
  POLL_OPTIONS ||--o{ POLL_VOTES : selected_by
  RALLY_PINS ||--o{ RALLY_RESPONSES : receives
```

---

## Deployment Diagram

```mermaid
flowchart LR
  Dev["Developer Workspace (c:/TripSplit)"] -->|"git push origin main"| GH["GitHub Repository"]
  Dev -->|"npm run db:deploy (Prisma CLI + .env DIRECT_URL)"| SupaDB["Supabase Managed PostgreSQL"]
  GH -->|"Auto Build (VITE_SUPABASE_URL + VITE_SUPABASE_ANON_KEY)"| Vercel["Vercel Edge CDN (Static SPA + vercel.json Rewrites)"]
  Vercel -->|"Serves Lazy JS Chunks & CSS"| Browser["User Browser (Desktop / Mobile PWA)"]
  Browser -->|"HTTPS Auth, RPCs, Realtime & Signed Storage URLs"| SupaCloud["Supabase Cloud (Auth, PostgREST, Storage, Realtime)"]
  SupaCloud --> SupaDB
  Browser -->|"Tiles & Live Geocoding"| Maps["OpenStreetMap, Open-Meteo, Photon, Nominatim"]
  Browser -->|"Offline Queue Persistence"| IDB["Browser IndexedDB & localStorage"]
```

---

## Technology Stack and Justification

| Layer | Technology (Version) | Technical Justification |
| :--- | :--- | :--- |
| **Frontend & Types** | React (`19.1.0`), TypeScript (`5.8.3`) | Strict compile-time contracts across money math, domain states, and RPC arguments. |
| **Build & Styling** | Vite (`6.3.5`), Tailwind CSS v4 (`4.1.6`) | Fast builds, manual vendor + lazy route chunking, responsive utility classes (`360px`–`1680px`), print CSS. |
| **Server State & Sync** | TanStack Query (`5.76.1`), Supabase Realtime | Background refetch deduplication synced via live PostgreSQL change subscriptions. |
| **Database & Auth** | Supabase (`@supabase/supabase-js` `2.49.4`), PostgreSQL | Enforces tamper-proof ledgers, unanimous deletion, and mutual live location inside SQL RLS & RPCs. |
| **Migrations** | Prisma CLI (`6.19.3`) | Declarative schema (`prisma/schema.prisma`) plus reproducible ordered SQL migrations (`0001`–`0009`). |
| **Maps & Geocoding** | Leaflet (`1.9.4`), OpenStreetMap, Open-Meteo, Photon, Nominatim | Zero-API-key interactive route maps with instant city hub fallback and resilient geocoding. |
| **Charts & Payments** | Chart.js (`4.4.9`), `react-chartjs-2` (`5.3.0`), `qrcode` (`1.5.4`) | Client-side spend analytics (`Doughnut`, `Bar`, `Line`) and compliant UPI QR rendering without `upi://` intent links. |
| **Offline Storage** | `idb` (`8.0.3`), `BroadcastChannel` | Reliable IndexedDB expense queue offline and cross-tab sync in Local Sandbox mode. |
| **Testing** | Vitest (`3.1.3`) | Fast zero-config TypeScript test suite for financial invariants, exports, geocoding, and sandbox E2E flows. |

---

## Core & Extra Features

### Core Trip & Finance Features
- **Trips & Onboarding (`TripsHome`, `AuthScreen`):** Email + password auth, quick guest access, 6-character join codes, `/join/:code` deep links, email invitations (direct add for existing profiles + `mailto:` link + automatic claiming on sign-up), multi-currency support (`INR`, `USD`, `EUR`, `GBP`, `JPY`, `THB`, `AED`, `SGD`), and one-click Rajasthan Demo Trip seeding.
- **Multi-Stop Route & Map (`RouteTab`):** Drag-and-drop & arrow reordering, `O(1)` middle-stop insertion, optimistic `version` locking on stops & leg travel modes (`car`, `bus`, `train`, `flight`, `bike`, `walking`), auto-geocoding of Source (`emerald`), Destination (`pink`), and intermediate stops (`teal`) with dashed Leaflet route polylines.
- **Expenses & Smart Splits (`ExpensesTab`):** Quick-add sheet with smart defaults, upfront fixed-cost flag, equal (fair remainder rotation) and exact splits, category/status filters, receipt image/PDF attachments, and `"Question this"` comment threads.
- **Balances, Settlement & Exports (`BalancesTab`):** Live net ledgers, bitmask-DP minimum transfer plan, payee-confirmed UPI/Cash/Bank tracker, WhatsApp settlement reminders, 80%/100% budget progress alerts, Chart.js analytics (`Category Breakdown`, `Paid vs Consumed`, `Day-wise Spending Trend`), CSV statement export, and print-ready PDF views.

### Extra Features
- **Unanimous Deletion Protection:** Deleting a shared or another member's expense creates a `void` change request requiring acceptance from **every involved member** (`affectedMemberIds`), blocked immediately if any member rejects.
- **Admin Late-Joiner Override:** Admins can include ineligible/late-joining members into specific expenses with logged `adminOverride` badges and before/after previews.
- **Member Leave Atomic Re-Split:** Leaving members get non-retroactive cutoffs (`leftAt`) and preview + auto-resplit of subsequent shared expenses (`needsReview` flagged on exact splits).
- **Shared Media & Ticket Vault (`GroupTab`, `VaultViewerModal`):** Upload tickets, PDFs, group photos, or PNR text notes (`<= 5 MB`), visible to everyone by default or restricted to selected members, linked to stops/legs (auto-preserved as unlinked if deleted), with Gate View & offline download.
- **In-Trip Polls Tied to Route:** 2–6 option polls with closing timer, single changeable vote, `>=50%` quorum check, and one-tap single-use route mutations (`add_stop` / `set_leg_mode`).
- **"Meet Here" Rally Pins & Mutual Live Location:** Countdown meetup banners with `"On my way"` / `"I'm here"` statuses, WhatsApp pin sharing, and opt-in mutual live GPS tracking (15-minute expiry, zero history, auto-erased on leave/close/stop).
- **IndexedDB Offline Queue & Local Sandbox:** Offline-created expenses display `"Waiting to sync"` and flush automatically when online; Local Sandbox mode lets multi-tab personas (`Aman`, `Riya`, `Karan`) run every feature without a backend.

---

## Approach, Logic & Complete Workflow

### Architectural Approach & Core Logic

1. **Dual-Mode Adapter Pattern:** All UI components communicate strictly through `dataService` ([src/lib/dataService.ts](file:///c:/TripSplit/src/lib/dataService.ts)), which routes seamlessly between Supabase RPCs/Realtime (live mode) and `localSandbox` (`localStorage` + `BroadcastChannel` in sandbox/test mode).
2. **State Consistency & Real-Time Reconciliation:** `TripShell` loads a complete `TripBundle` via TanStack Query and subscribes to `postgres_changes` (or `BroadcastChannel`). Mutations either return immediately or resolve through optimistic locks (`version`) before invalidating `['trip-bundle', tripId]`.
3. **Expense Change State Machine:**
   - **Non-money metadata** (`title`, `category`, `notes`) updates immediately and writes an `audit_log` entry.
   - **Money/split edits** run `analyzeExpenseChangeImpact`: if only the actor is affected, applies immediately; otherwise creates an `edit` `ChangeRequest` tracking `worseOffMemberIds`. Approves when all worse-off members + one non-requester approve, or after 24h with `>50%` affected majority + non-requester approval and zero worse-off rejections.
   - **Delete (`void`) requests** enforce strict unanimous approval across 100% of `affectedMemberIds` with no 24h auto-approval bypass.
4. **Geocoding Pipeline:** Resolves `KNOWN_PLACES` hubs (exact & comma-split city) in `0ms` -> deduplicates in-flight async calls -> queries `Open-Meteo` -> `Photon` -> `Nominatim`, preventing React StrictMode double-fetch drops and rate-limit bursts.

### How the Solution Works (Complete End-to-End Workflow)

```mermaid
flowchart LR
  S1["1. Auth & Trip Creation (Email/Guest/Sandbox -> Origin & Dest Geo)"] --> S2["2. Group & Eligibility (Join Code / Email Invite -> eligibleFrom Window)"]
  S2 --> S3["3. Route & Media (Leaflet Map, Leg Modes & Shared Vault)"]
  S3 --> S4["4. Expense Logging (Integer Splits, Offline Queue & Receipts)"]
  S4 --> S5["5. Consensus Protection (Edits & Unanimous Void Approval)"]
  S5 --> S6["6. Settlement (Bitmask DP -> UPI QR -> Payee Confirm)"]
  S6 --> S7["7. Close & Export (Charts, CSV Statement & Print PDF)"]
```

1. **Step 1 — Authentication & Trip Initialization:** Users sign in via Email/Password, Guest Anonymous auth, or one-click Local Sandbox (`AuthScreen`). Creating a trip (`TripsHome`) specifies trip name, origin, destination, dates, base currency, and optional budget. `dataService.createTrip` concurrently resolves origin & destination coordinates (`geocodePlaceWithTimeout`) and saves both initial route stops (`order_key` `1000` and `2000`) plus connecting leg (`car`) inside Postgres/Sandbox.
2. **Step 2 — Team Onboarding & Eligibility Windows:** Admins invite friends via shareable `/join/:code` link, 6-character code, or email (`rpc_invite_member_by_email` either adds registered profiles directly or queues an auto-claimed pending invite). Members joining before `startDate` get `eligibleFrom = null` (included in advance bookings); later joiners get `eligibleFrom = joinedAt` and are excluded by default from earlier bills.
3. **Step 3 — Route Coordination, Polls & Shared Media Vault:** On `RouteTab`, any unpinned stop is auto-geocoded once without blocking renders; teammates reorder stops via drag-and-drop/arrows, insert stops in `O(1)` using midpoint `order_key`, switch leg travel modes (`rpc_update_leg_mode` with optimistic `version` checks), and vote in route-tied polls (`>=50%` quorum -> 1-tap route application). Travelers upload tickets/PDFs/photos/PNRs (`<= 5 MB`) into `trip-vault` visible to all members by default or scoped by allow-list.
4. **Step 4 — Live Tracking & Expense Capture:** For meetups, travelers drop `"Meet Here"` rally pins and can opt into mutual live GPS sharing (`live_locations` enforced via 15-minute mutual RLS). On `ExpensesTab`, expenses default to eligible participants and integer-unit `splitEqually` (with remainder rotation) or validated `exact` allocations. When offline, expenses queue safely in IndexedDB (`idb`) and flush idempotently on reconnect.
5. **Step 5 — Tamper-Resistant Expense Protection & Audit Trail:** Direct SQL updates/deletes on shared money rows are blocked by RLS. Deleting an expense involving anyone else triggers a `void` change request requiring unanimous `approve` votes from **every involved member**; any single `reject` locks the expense active, and every vote/action logs to `audit_log`. If a member leaves (`markMemberLeft`), subsequent expenses preview and atomically re-split.
6. **Step 6 — Minimum-Transfer Settlement & Payee Confirmation:** `calculateMemberLedgers` aggregates active expenses and confirmed payments so all member balances sum to `0`. `computeMinimumSettlement` runs bitmask DP (`n <= 16`) to produce minimum transfers. Debtors view masked payee UPIs revealed on demand (`rpc_get_payee_upi`) alongside a browser-rendered UPI QR code and Copy buttons; balances adjust only when the payee explicitly clicks **Confirm** on Incoming Tracker.
7. **Step 7 — Close, Analytics & Statement Export:** Admins can lock the trip (`closeTrip`, erasing ephemeral live locations), review `Doughnut` / `Bar` / `Line` Chart.js breakdowns and budget caps (80% / 100% alerts), share WhatsApp reminders, export formula-safe CSV statements (`CWE-1236` hardened), or print PDF summaries.

---

## Assumptions Made

- **Single Base Currency per Trip:** All expenses and settlements within a trip share one chosen currency (`INR`, `USD`, `EUR`, `GBP`, `JPY`, `THB`, `AED`, `SGD`) with exact integer minor units (`100` minor units/unit, `1` for `JPY`) to avoid volatile live FX drift inside ledgers.
- **Deterministic Non-Zero-Remainder Fairness:** When `amountMinor % n !== 0`, extra single paise/cents are assigned deterministically by `rotationFromKey(clientId)` rather than manual rounding overrides so repeated views never shift cents.
- **Consistent UTC Timestamp Ordering:** Expense timestamps and member `joinedAt` / `eligibleFrom` / `leftAt` boundaries rely on UTC ISO-8601 timestamps normalized by the database/client; local display uses browser locale formatting.
- **Foreground Browser Location Scope:** Because standard web apps cannot keep background GPS sockets open reliably after a tab closes, mutual live location updates operate while the TripSplit tab remains open in the foreground (`15s` throttle, `15m` Postgres expiry).
- **Direct Payee Verification Over Unverified UPI Deep Links:** Per NPCI UPI guidelines (Sept 2026 clause 7.9), TripSplit renders a standard in-person QR + copyable UPI ID without invoking `upi://` intent buttons, assuming payees manually confirm receipt before ledger settlement.
- **Public Geocoding Availability with Graceful Fallback:** Route auto-pinning assumes client network reachability to `Open-Meteo` / `Photon` / `Nominatim` for lesser-known towns, while major hubs resolve offline via `KNOWN_PLACES` and manual fallback remains available in the stop list.
- **Small-to-Medium Travel Party Sizes for Exact Optimal Partitions:** Optimal `O(3^n)` subset DP assumes `<= 16` simultaneous unsettled members (`balanceMinor !== 0`), seamlessly handing off larger events to `O(n^2 log n)` greedy matching.

---

## Algorithms and Their Complexity

Implemented and unit-tested in [src/lib/money.ts](file:///c:/TripSplit/src/lib/money.ts):

1. **Deterministic Fair Remainder Rotation (`splitEqually`)**
   - `base = floor(totalMinor / n)`, `rem = totalMinor % n`; adds `+1` minor unit sequentially starting from `rotationFromKey(id) % n`. Guarantees `sum(shares) === totalMinor`.
   - **Complexity:** `O(n)` time, `O(n)` space.
2. **Eligibility Window & Exit Re-Split (`checkMemberEligibility`, `computeLeaveResplitPreview`)**
   - Compares `occurredAt` against `[eligibleFrom, leftAt]` in `O(1)` per member; scans `E` active expenses after exit across `k` participants.
   - **Complexity:** `O(E * k)` time, `O(E * k)` space.
3. **Zero-Sum Net Ledger Aggregation (`calculateMemberLedgers`)**
   - Single pass over `M` members, `E` active expenses (`S` shares), and `P` confirmed payments: `balance = paid - consumed + paymentsSent - paymentsReceived`.
   - **Complexity:** `O(M + S + P)` time, `O(M)` space.
4. **Optimal Minimum-Transfer Settlement (`computeMinimumSettlement`)**
   - Filters `n` non-zero balances (`sum === 0`) and finds the maximum partition into disjoint zero-sum subsets (`maxGroups`), achieving minimum transfers `n - maxGroups`:
     - **`n <= 16`:** Precomputes subset sums via LSB DP (`O(2^n)`), evaluates zero-sum submask partitions containing `lsb(mask)` (`O(3^n)` worst case), then matches debtors & creditors greedily per subgroup.
     - **`n > 16`:** Direct `settleGroupGreedy` sorting largest debtor against largest creditor (`O(n^2 log n)` worst case).
5. **Change Impact & Vote Evaluation (`analyzeExpenseChangeImpact`, `evaluateChangeRequestStatus`)**
   - Computes net balance delta `after - before` per involved member to classify `worseOffMemberIds` and evaluates unanimous (`void`) or worse-off/24h-majority (`edit`/`restore`) rules in `O(k + V)` time.

---

## API & PostgreSQL RPC Reference

### Client Data Service API (`src/lib/dataService.ts`)

| Domain | Client Methods | Underlying Supabase RPC / Storage |
| :--- | :--- | :--- |
| **Auth & Profile** | `getCurrentUser`, `signUpWithEmail`, `signInWithEmail`, `signInGuest`, `syncMyProfile`, `signOutUser`, `switchSandboxPersona` | Supabase Auth + `rpc_sync_my_profile` |
| **Trips & Invites** | `listMyTrips`, `createTrip`, `joinTripByCode`, `inviteMemberByEmail`, `cancelTripInvite`, `seedDemoTrip`, `fetchTripBundle` | `rpc_create_trip`, `rpc_join_trip`, `rpc_invite_member_by_email`, `rpc_cancel_trip_invite`, `rpc_seed_demo_trip` |
| **Members & Budget** | `updateMyProfile`, `setMemberRole`, `markMemberLeft`, `closeTrip`, `reopenTrip`, `updateBudget` | `rpc_update_member_profile`, `rpc_set_member_role`, `rpc_mark_member_left`, `rpc_close_trip`, `rpc_reopen_trip`, `rpc_update_trip_budget` |
| **Route & Modes** | `saveStop`, `deleteStop`, `reorderStops`, `updateLegMode` | `rpc_save_stop`, `rpc_delete_stop`, `rpc_reorder_stops`, `rpc_update_leg_mode` |
| **Expenses & Trust** | `addExpense`, `updateExpenseMetadata`, `adminIncludeInExpense`, `requestExpenseChange`, `voteChangeRequest`, `addExpenseComment`, `uploadReceiptFile` | `rpc_add_expense`, `rpc_update_expense_metadata`, `rpc_admin_include_in_expense`, `rpc_request_expense_change`, `rpc_vote_change_request`, `comments` table, Storage `trip-vault` |
| **Payments** | `getPayeeUpi`, `createPayment`, `resolvePayment` | `rpc_get_payee_upi`, `rpc_create_payment`, `rpc_resolve_payment` |
| **Vault, Polls & Rally** | `addVaultAttachment`, `deleteVaultAttachment`, `getVaultFileUrl`, `createPoll`, `votePoll`, `applyPollWinner`, `createRallyPin`, `respondRallyPin`, `shareLiveLocation`, `stopLiveLocation` | `attachments`, Storage signed URLs, `rpc_create_poll`, `poll_votes`, `rpc_apply_poll_winner`, `rally_pins`, `rally_responses`, `live_locations` |

---

## Error Handling & Failure Modes

| Failure Scenario | Guard / Validation Mechanism | Behavior & User Recovery |
| :--- | :--- | :--- |
| **Concurrent Stop / Leg Edit** | Optimistic `expectedVersion` check in `rpc_save_stop`, `rpc_update_leg_mode`, and `localSandbox` | Raises `"Conflict: ... changed concurrently. Refresh to see latest."`, reverts optimistic `localLegOverrides`, refreshes live bundle, and surfaces clear `ErrorState` banner. |
| **Unilateral Expense Delete / Reject** | Unanimous vote rule in `evaluateChangeRequestStatus` & `rpc_vote_change_request` | Keeps original expense active, marks request `rejected` immediately if any involved member rejects, logs event in `audit_log`. |
| **Exact Split Mismatch** | `validateExactSplit` (`sum !== totalMinor`) | Blocks submission inline and displays exact remaining minor-unit discrepancy (`diffMinor`). |
| **Duplicate Payment / Reference** | Idempotent `clientId` + UTR `referenceNumber` duplicate check | Prevents double-recording on retries or duplicate UTR submissions with clear validation message. |
| **Offline Expense Submission** | IndexedDB `enqueueOfflineExpense` | Stores payload safely locally, displays amber `"Waiting to sync"` queue card, and flushes automatically on browser `online` event or manual refresh. |
| **Map / Geocoding / GPS Failure** | Multi-provider fallback (`geocode.ts`), `mapError` guard, `navigator.geolocation` error handler | Falls back gracefully to route stop list view if tiles fail; provides manual **"Pin Stops on Map"** button for unrecognized spots; surfaces clear GPS permission messages without crashing the tab. |
| **Unconfigured Environment** | `isSupabaseConfigured` check in `src/lib/supabase.ts` | Shows explicit configuration notice (`VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY`) and offers one-click **Try Local Sandbox** entry. |

---

## Project Folder Structure

```text
TripSplit/
├── docs/
│   └── screenshots/                         # 8 verified UI captures embedded below
├── prisma/
│   ├── schema.prisma                        # Full PostgreSQL relational schema
│   └── migrations/                          # 9 ordered SQL migrations (tables, RLS, RPCs, realtime, invites)
│       ├── 202612070001_initial_schema/
│       ├── 202612070002_rpc_functions/
│       ├── 202612070003_realtime_and_demo/
│       ├── 202612070004_grants_and_rpc_fix/
│       ├── 202612070005_live_location_rls_fix/
│       ├── 202612070006_email_profiles_and_invites/
│       ├── 202612070007_unanimous_delete_protection/
│       ├── 202612070008_fresh_mutual_location/
│       └── 202612080009_demo_upi_profiles/
├── src/
│   ├── components/
│   │   └── ui.tsx                           # Design primitives, focus-trapped accessible Modal, Button, Card, Badge
│   ├── features/
│   │   ├── auth/
│   │   │   └── AuthScreen.tsx               # Hero showcase, Email/Password sign-in, Guest & Sandbox login
│   │   ├── trips/
│   │   │   └── TripsHome.tsx                # Dashboard, Create Trip, Join Code, Demo Trip seeding
│   │   └── trip/
│   │       ├── TripShell.tsx                # Sticky bar, desktop sidebar, mobile nav, lazy tab loader, Rally banner
│   │       ├── RouteTab.tsx                 # Leaflet route map, auto-geocoder, stop reordering & leg travel modes
│   │       ├── ExpensesTab.tsx              # Quick-add, split editor, Deletion Protection, comments & receipts
│   │       ├── BalancesTab.tsx              # Net balances, minimum transfers, UPI QR pay modal, Chart.js analytics
│   │       ├── GroupTab.tsx                 # Trust & Audit log, Media Vault, Polls, Rally Pins, Mutual Live Location
│   │       └── VaultViewerModal.tsx         # Offline-downloadable ticket/photo/PNR Gate Viewer modal
│   ├── lib/
│   │   ├── dataService.ts                   # Unified Supabase / Local Sandbox API adapter
│   │   ├── localSandbox.ts                  # Full client-side simulator backed by localStorage & BroadcastChannel
│   │   ├── money.ts                         # Integer currency parser, eligibility, bitmask DP & impact analysis
│   │   ├── geocode.ts                       # StrictMode-safe multi-provider geocoding & city hub lookup
│   │   ├── export.ts                        # CWE-1236-safe CSV builder & WhatsApp deep links
│   │   ├── offlineQueue.ts                  # IndexedDB expense queue (`idb`)
│   │   ├── supabase.ts                      # Typed Supabase client & config guard
│   │   └── *.test.ts                        # 4 Vitest test files (31 passing tests)
│   ├── types/
│   │   └── domain.ts                        # Shared domain TypeScript interfaces
│   ├── App.tsx                              # Route parsing (`/join/:code`, `/trip/:id`) & auth router
│   ├── index.css                            # Tailwind v4, Prism White Aurora theme & print styles
│   └── main.tsx                             # React StrictMode entrypoint
├── .env.example                             # Environment template for Vite & Prisma
├── index.html                               # App shell & favicon
├── package.json                             # Build, Prisma DB, test & `check` scripts
├── vercel.json                              # SPA rewrite config for Vercel
└── vite.config.ts                           # Vite chunking & Vitest config
```

---

## Setup and Execution Instructions

### 1. Install Dependencies
```bash
git clone <your-repo-url>
cd TripSplit
npm install
```

### 2. Configure Environment Variables
Using [.env.example](file:///c:/TripSplit/.env.example) as a guide:
- **`.env.local`** *(Vite browser variables — public anon key only)*:
  ```env
  VITE_SUPABASE_URL=https://phzwjqjxraqarclzkwya.supabase.co
  VITE_SUPABASE_ANON_KEY=your-public-anon-key
  ```
- **`.env`** *(Prisma CLI only — never commit or prefix with `VITE_`)*:
  ```env
  DATABASE_URL="postgresql://postgres.phzwjqjxraqarclzkwya:YOUR_DB_PASSWORD@aws-0-ap-south-1.pooler.supabase.com:6543/postgres?pgbouncer=true"
  DIRECT_URL="postgresql://postgres.phzwjqjxraqarclzkwya:YOUR_DB_PASSWORD@aws-0-ap-south-1.pooler.supabase.com:5432/postgres"
  ```
*(Leaving `VITE_SUPABASE_ANON_KEY` empty runs **Local Sandbox** mode automatically for instant browser testing.)*

### 3. Deploy Database Migrations & Configure Supabase Auth
```bash
npm run db:validate
npm run db:deploy
```
Optional Prisma tools: `npm run db:status`, `npm run db:studio`.  
In **Supabase Dashboard -> Authentication**, enable **Email** (disable **Confirm email** during rapid testing) and **Anonymous Sign-Ins**, and add your local/production URLs under **URL Configuration**.

### 4. Verify & Run Locally
```bash
npm run check          # Runs tsc -b --noEmit + 42 Vitest tests + production Vite build
npm run test:coverage  # Runs Vitest with V8 code coverage summary
npm run dev            # Start local Vite dev server (http://localhost:5173)
```

### 5. Deploy to Vercel
Add `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` in **Vercel -> Project Settings -> Environment Variables**, then click **Redeploy** so Vite embeds the keys at build time.

---

## Screenshots & UI Walkthrough

Captured live on `http://localhost:5173/` across all core workspaces:

### 1. Auth & Hero Showcase
![Auth and Hero Showcase](docs/screenshots/01-auth-screen.png)

### 2. Trips Dashboard & Demo Seeding
![Trips Home Dashboard](docs/screenshots/02-trips-home.png)

### 3. Auto-Geocoded Route Map (Source, Destination & Leg Modes)
![Interactive Route Map](docs/screenshots/03-route-map.png)

### 4. Expenses Ledger, KPI Strip & Deletion Protection
![Expenses Tab](docs/screenshots/04-expenses-tab.png)

### 5. Unanimous Expense Deletion Lock Modal
![Delete Expense Protection Modal](docs/screenshots/05-delete-protection-modal.png)

### 6. Live Net Balances, Budget Progress & Minimum Transfers
![Balances and Minimum Transfers](docs/screenshots/06-balances-and-qr.png)

### 7. Interactive Chart.js Analytics & CSV / Print Export
![Analytics and Exports](docs/screenshots/07-analytics-charts.png)

### 8. Trust & Audit Log, Shared Media Vault, Polls & Rally Banner
![Group Trust Vault Polls and Rally](docs/screenshots/08-group-vault-rally.png)

---

## Limitations and Future Improvements

- **Foreground-Only Web GPS:** Browser `navigator.geolocation.watchPosition` cannot update locations when the tab or phone screen is closed; the Rally UI states this clearly while keeping coordination ephemeral.
- **Greedy Fallback Above 16 Unsettled Members:** While groups up to `16` unsettled members receive guaranteed exact minimum transfers via bitmask DP (`O(3^n)`), larger groups switch to `settleGroupGreedy` to keep browser runtime instantaneous.
- **Single-Currency Trip Ledgers:** Each trip operates in one consistent base currency (`INR`, `USD`, `EUR`, etc.) with exact integer minor units rather than live FX conversion.
- **Future Enhancements:**
  - Web Push / Supabase Edge Function notifications for pending delete approvals, incoming payment confirmations, and rally pins.
  - Per-expense multi-currency support with timestamp-locked FX rates.
  - Receipt OCR extraction to pre-fill titles, dates, totals, and exact line splits automatically.
  - Automated Playwright E2E CI pipeline running against an ephemeral local Supabase container alongside live PostgreSQL RLS assertion tests.
