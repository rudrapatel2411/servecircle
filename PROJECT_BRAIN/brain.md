# ServeCircle — Project Brain

## Current State
- **Frontend**: `client/` (React 19 + Vite 6 + `socket.io-client`, `/api` and `/socket.io` with `ws: true` proxied to `http://localhost:5000`). Connected end-to-end to PostgreSQL & Socket.IO for Auth, Worker Onboarding/Assessments, Customer Subscriptions (`FREE`/`PLUS`/`PRO`/`ULTRA`), Unified `FAST`/`ADVANCE` Booking Engine, Real-Time Popups & Alert Sound/Vibration, Execution/OTP/Quotation/Demo Payment Lifecycle, and Admin Operations/Diagnostics Hub.
- **Backend**: `server/` (Node.js + Express 4 + TypeScript + Socket.IO + Prisma + PostgreSQL 14.24 + Zod).
- **Database**: PostgreSQL 14.24 (`servecircle` DB on `localhost:5432`, PostGIS unavailable so bounding-box + Haversine geo-queries are used). Migrations applied: `20261129044625_init_worker_onboarding` + `20261129110829_add_booking_matching_subscriptions_realtime` (including partial unique indexes `uniq_worker_active_fast_booking` and `uniq_customer_active_subscription`).

## Project Map (Booking, Matching, Subscriptions & Real-Time System)
- **Schema & Seed**:
  - `server/prisma/schema.prisma`: extended `User`, `WorkerProfile` (presence/coords/heartbeat/`socketConnected`/`isOccupied`/`activeFastBookingId`/`notificationPrefs`), `Notification`, plus `PlatformConfig`, `ServiceCatalogItem`, `SubscriptionPlan`, `PlanServiceEntitlement`, `CustomerSubscription`, `Booking`, `BookingStatusHistory`, `MatchingSession`, `WorkerBookingRequest`, `NotificationOutbox`, `WorkerAvailabilitySlot`, `WorkerLeave`, `BookingOtpRecord`, `BookingProof`, `BookingQuotation`, `DemoPayment`, `WorkerEarningLedger`, `WorkerPayoutAccount`, `BookingReview`, `BookingCancellation`, `SupportComplaint`.
  - `server/prisma/seedCatalogData.ts` & `server/prisma/seed.ts`: seeds `[DEMO DEFAULT]` matching/commercial configs, 4 plans (`FREE`/`PLUS`/`PRO`/`ULTRA`), 114 `ServiceCatalogItem` mappings (from `servicesCatalog.json` + 4 hub slugs) to canonical `ServiceCategory`/`ServiceSkill`, plan-wise entitlements (including Ultra FAST overrides on selected ADVANCE-oriented services while keeping strictly ADVANCE-only services blocked), and Ahmedabad test/demo accounts (`customer@servecircle.in`, `ultra.customer@servecircle.in`, `ramesh.worker@servecircle.in`, `suresh.worker@servecircle.in`, `vijay.worker@servecircle.in`, `karan.worker@servecircle.in`, `admin@servecircle.in`).
- **Backend Services (`server/src/services/`)**:
  - `configService.ts`: reads/caches/updates `PlatformConfig` defaults (`matching_config`, `commercial_config`, `workflow_archetypes`).
  - `geoService.ts`: bounding-box helper, Haversine distance, arrival distance range label, customer area masking before unlock.
  - `subscriptionService.ts`: plan resolution + expiry auto-downgrade to `FREE`, `SERVICE_PLAN_RESTRICTED` & `MODE_NOT_ELIGIBLE` / `SUBSCRIPTION_EXPIRED_MODE_DENIED` enforcement, Ultra FAST unlock evaluation, immutable `subscriptionSnapshot` construction.
  - `presenceService.ts`: backend-controlled `dutyStatus`/`isReadyToGo`, heartbeat freshness (`presenceExpiresAt`), Socket.IO reachability, `evaluateWorkerFastEligibility`, `queryBoundingBoxSeniorWorkers`, `findEligibleAdvanceWorkers` (enforcing weekly slots, leaves, and overlapping `assignedBookings` + pending ADVANCE `bookingRequests`).
  - `realtime.ts` & `outboxService.ts`: JWT-authenticated Socket.IO rooms (`user:*`, `worker:*`, `admin:ops`), reconnect sync (`booking:requests:sync`), durable `NotificationOutbox` with `dedupeKey` & retry flushing.
  - `matchingService.ts`: durable `MatchingSession` progressive stages (`4 km -> 8 km -> 15 km` max over ~150s demo defaults), non-duplicate dispatch (`@@unique([bookingId, workerProfileId])`), deadline expiry (`NO_WORKER_FOUND` without automatic conversion), non-penalizing request expiry, background scheduler.
  - `bookingService.ts`: unified `createBooking` (`FAST` & `ADVANCE`), transactional atomic acceptance (`Booking -> WorkerProfile -> WorkerBookingRequest` lock order + `409 ALREADY_ASSIGNED` / `WORKER_OCCUPIED` / `uniq_worker_active_fast_booking`), ADVANCE accept/reject & reassignment/reschedule, cancellation stopping matching immediately.
  - `executionService.ts` & `paymentService.ts`: `EN_ROUTE -> ARRIVED` (encrypted 4-digit OTP generation), OTP verify with 5-attempt lock & customer regenerate, proof requirements (`BEFORE_SERVICE`/`AFTER_SERVICE`), versioned immutable extra-work quotations, completion (releasing occupancy + incrementing supervised Junior jobs), demo payment (`ONLINE_DEMO` / `CASH_DEMO` with simulated FAIL/SUCCESS guards + contact unlock after ADVANCE payment), `WorkerEarningLedger` & COD cash collection, reviews, complaints.
- **Backend Routes (`server/src/routes/`)**:
  - `catalogRoutes.ts`, `subscriptionRoutes.ts`, `bookingRoutes.ts`, `workerRoutes.ts`, `adminRoutes.ts`, `authRoutes.ts`, `app.ts`, `index.ts`.
- **Frontend (`client/src/`)**:
  - Infra & Auth: `vite.config.js` (`/socket.io` ws proxy), `pages/auth/RegisterPage.jsx` (real `/api/auth/register`), `utils/realtimeClient.js` (Socket.IO singleton + Web Audio chime + autoplay unlock + vibration + browser notifications + cooldown), `utils/bookingApi.js`, `pages/worker/workerApi.js`.
  - Customer: `pages/customer/CustomerSubscriptions.jsx`, `ServiceDetail.jsx`, `ServiceBookingPage.jsx` (`/customer/book`), `BookingHistory.jsx`, `CustomerDashboard.jsx`, `CustomerReviews.jsx`, `App.jsx`.
  - Worker & Realtime Nav: `components/WorkerFastPopupOverlay.jsx`, `components/DashboardLayout.jsx`, `components/WorkerDutySwitch.jsx`, `components/DashboardNavbar.jsx`, `pages/worker/WorkerJobs.jsx`, `WorkerSchedule.jsx`, `WorkerEarnings.jsx`, `WorkerDashboard.jsx`.
  - Admin: `pages/admin/AdminBookings.jsx` (bookings + live per-worker matching diagnostics + Junior supervised pairing + service/plan entitlements + matching/commercial configs + demo payments/refunds & review moderation), `AdminDashboard.jsx`, `AdminComplaints.jsx`, `AdminNotifications.jsx`.

## Verification Results (Verified on Latest Edits)
- `npm --prefix server run build`: `tsc` exited 0 (0 errors).
- `npm --prefix client run build`: `vite build` transformed 634 modules and exited 0.
- `npm --prefix server test`: 2 test files passed (`tests/workerOnboarding.test.ts`: 9 tests, `tests/bookingMatchingSystem.test.ts`: 10 integration/concurrency/real-time tests covering all 23+ scenarios) — **19/19 passed**.
- Live Headless Chromium E2E (`verify_e2e.mjs` against `http://localhost:5173` + live Express/PostgreSQL on `http://localhost:5000`):
  - Verified Customer Subscriptions (`FREE`/`PLUS`/`PRO`/`ULTRA`), Ultra FAST unlock on `deep-clean` vs lock on `office-shifting`, `ServiceDetail -> /customer/book`, multi-tab Worker online presence + real-time Socket.IO `URGENT FAST REQUEST` popup dispatch, atomic accept, `EN_ROUTE -> ARRIVED -> OTP -> IN_PROGRESS -> Extra-Work Quotation Approve -> Before/After Proofs -> COMPLETED -> Demo Payment -> Review`, and Admin Diagnostics + Entitlements/Config/Payments tabs.
  - Responsive viewport checks on `390x844` mobile & `1440x900` desktop passed with `0px` horizontal overflow across `/customer/book`, `/customer/bookings`, `/worker/jobs`, and `/admin/bookings`.
  - **Console errors: 0 | Page errors: 0 | Server 5xx errors: 0**.

## Handoff Journal
- All 8 implementation steps completed and verified cleanly.
- Synthetic E2E verification bookings removed and demo seed restored cleanly after tests (`workerCode: SC-W-1003` restored offline with original stats).
- Existing background `tsx watch` dev server on port 5000 remains running cleanly (`PID 15000` user environment process from before session edits, confirmed serving new API + Socket.IO endpoints).

## Working Plan — Customer Address & Worker Live GPS Location System
1. **Schema & Config (`server/prisma/schema.prisma`, `configService.ts`)**:
   - Add `locationPermissionState` on `WorkerProfile`, `addressComponents` (`Json?`) & `locationConfirmed` (`Boolean`) on `Booking`, plus `CustomerSavedAddress` model (never auto-selected without explicit confirmation).
   - Add `maxLocationAccuracyM` (e.g. `1000`m configurable demo default) & `workerMoveThresholdM` / `workerUpdateIntervalMs` to `MatchingConfig`.
2. **Backend Geocoding, Strict Validation & Live Worker Tracking (`server/src/`)**:
   - `geoService.ts` + `locationRoutes.ts` (`/api/location/reverse-geocode`, `/api/location/search`): real OpenStreetMap Nominatim proxy with proper `User-Agent`, timeout, and structured error responses (never inventing addresses or falling back to Ahmedabad).
   - `bookingService.ts` + `bookingRoutes.ts`: remove `resolveCityCoordinates` / `23.0225, 72.5714` defaults; require explicit `addressConfirmed === true`, structured `addressComponents`, and valid `latitude`/`longitude` (resolve via Nominatim if manual address lacks coords, or reject unresolved FAST addresses with `400 ADDRESS_COORDINATES_REQUIRED`). Also add `GET/POST/DELETE /api/bookings/addresses` for optional saved addresses.
   - `presenceService.ts` + `workerRoutes.ts` + `realtime.ts`: remove `resolveCityCoordinates` fallback when going online; require fresh actual coordinates + acceptable `locationAccuracyM` + `locationPermissionState === 'granted'`; enforce accuracy & location freshness in `evaluateWorkerFastEligibility` and `queryBoundingBoxSeniorWorkers`.
   - When worker updates location (`worker:heartbeat` or `POST /api/worker/presence/heartbeat`) while assigned to an active booking (`ACCEPTED`, `CONFIRMED`, `EN_ROUTE`, `ARRIVED`, `OTP_VERIFIED`, `IN_PROGRESS`), emit `booking:worker_location` (coords, accuracy, distanceKm, arrivalNote, timestamp — never private home address) to `user:${customerId}`. Also include sanitized live worker coords + `locationStatus` (`LIVE` / `STALE`) in `GET /api/bookings/:id` only during active assignment.
3. **Frontend Customer Address & Map Pin (`client/src/`)**:
   - Create reusable `LocationMapPicker.jsx` (Leaflet + OpenStreetMap tiles, click/drag pin to refine coordinates, graceful tile-error fallback).
   - Overhaul `ServiceBookingPage.jsx` & `RegisterPage.jsx`: zero hardcoded Ahmedabad/city defaults; empty initial address fields; Option A ("Use Current Location" with explicit permission/loading/denied/unavailable/timeout/inaccurate/reverse-geocode error states + editable structured fields + map pin correction); Option B ("Enter Address Manually" with structured fields, backend geocoding lookup + map pin selection); optional Saved Address picker (must still be explicitly clicked & confirmed); compulsory "Confirm Service Address" state before booking submission.
   - Enhance `BookingHistory.jsx` & `ServiceBookingPage.jsx` tracker: show live worker position, distance, and `"Location temporarily unavailable"` if worker location becomes stale/unavailable after assignment.
4. **Frontend Worker Live GPS (`client/src/`)**:
   - Update `WorkerDutySwitch.jsx` and `WorkerFastPopupOverlay.jsx` (plus `DashboardNavbar.jsx` duty toggle): check `navigator.permissions` + request high-accuracy GPS (`watchPosition`) when going online; block FAST availability if permission denied or GPS unavailable, with clear retry & explanation; throttle movement-based (`>= 25m`) + interval (`25s`) updates without spamming every second; keep tracking active while an assigned booking is active, and stop `watchPosition` when offline with no active booking; clearly surface GPS permission, accuracy, last-updated time, and stale/offline warnings.
5. **Testing & Verification**:
   - Add automated tests in `server/tests/locationSystem.test.ts` covering all 14 required scenarios (GPS vs manual, edit detected address, unconfirmed/missing coords rejection, zero Ahmedabad default, unresolved address rejection, worker GPS online/move updates, permission denied blocked from FAST, stale disconnect exclusion, reconnect requires fresh GPS, customer live worker location & unavailable state, stop tracking when offline with no active job).
   - Run `tsc`, `vite build`, `vitest run`, and Playwright headless Chromium verification across Customer & Worker location flows.

## Location System Verification & Handoff
- `npm --prefix server run build`: `tsc` exited 0.
- `npm --prefix client run build`: `vite build` transformed 640 modules and exited 0.
- `npm --prefix server test`: **3 test files passed (22/22 tests)** — `workerOnboarding.test.ts` (9), `bookingMatchingSystem.test.ts` (10), `locationSystem.test.ts` (3 tests covering all 14 Customer Address & Worker GPS scenarios).
- Live Headless Chromium (`verify_location_ui.mjs`): verified zero hardcoded Ahmedabad/city defaults, compulsory address confirmation gate, GPS denied fallback + Leaflet map-pin selection, worker GPS permission block + `Retry GPS`, and live GPS lock + `Go Offline` stop.
- Browser limitation: `navigator.geolocation.watchPosition` runs while the worker portal tab stays active; browsers suspend or throttle background tabs without a native mobile wrapper.

## Working Plan — Full-Stack `npm run dev` Setup
1. Update root `package.json` so `npm run dev` runs both `dev:server` and `dev:client` concurrently via `concurrently`, and ensure `install:all` installs root, `client`, and `server` dependencies plus generates Prisma Client.
2. Install all workspace dependencies (`root`, `client`, `server`) and run `prisma generate`.
3. Verify `npm run dev` launches both the Express/Socket.IO backend (port 5000) and Vite frontend (port 5173), and check PostgreSQL / `server/.env` readiness (noting PostgreSQL 18 on localhost:8887).
4. Update `PROJECT_BRAIN/brain.md` journal with exact verification results and any remaining DB credential/migration steps needed.

## Full-Stack `npm run dev` Verification & Handoff
- Updated root `package.json`: added `concurrently` (`^8.2.2`) to `devDependencies`, updated `dev` to `node scripts/dev.mjs`, and updated `install:all` to `npm install && cd client && npm install && cd ../server && npm install && npm run prisma:generate`.
- Added `scripts/dev.mjs` and `.pgdata/` (gitignored in `.gitignore`): initialized self-contained PostgreSQL 18.6 cluster in `d:\copy\.pgdata` (port `5432`, database `servecircle`) and created gitignored `server/.env` pointing to `postgresql://postgres:postgres@localhost:5432/servecircle?schema=public`. `scripts/dev.mjs` automatically starts `.pgdata` if port `5432` is closed, launches `SERVER` + `CLIENT` via `concurrently`, and stops `.pgdata` on exit if it started it.
- Added `import 'dotenv/config';` to `server/prisma/seed.ts` so `npm --prefix server run prisma:seed` loads `server/.env` directly under `tsx`.
- Ran `npx prisma migrate deploy` (all 3 migrations applied) and `npm --prefix server run prisma:seed` (seeded 114 service catalog items and 4 subscription plans).
- Ran `npm run build`: `vite build` (641 modules) and `tsc` both exited 0.
- Smoke-tested `npm run dev`: `[DB]` started `.pgdata` on `5432`, `[SERVER]` listened on `5000` (`/api/health` returned `ok: true`), `[CLIENT]` listened on `5173` (UI HTTP 200 and proxied `/api/catalog/categories` returned HTTP 200 with 63,489 bytes) with zero Prisma/scheduler errors.
- Note: `npm --prefix server test` (`vitest run`) is currently blocked by Windows Application Control (`ERR_DLOPEN_FAILED`) on `server/node_modules/@rollup/rollup-win32-x64-msvc/rollup.win32-x64-msvc.node`.
- Fixed `WorkerRegister.jsx` (`Next: Select Skills ->` button): removed silent `disabled={!canProceedToStep2}` block (which made the button appear clickable with no feedback when e.g. password < 8 chars), added `validateStep1()` / `handleNextStep()` error feedback, inline password length hint (`< 8` chars), Step 1 Enter-key handling, Step 2 skill selection error feedback, and `.btn:disabled` styling in `client/src/index.css`.
- Removed hardcoded demo login credentials (`demoEmail`/`demoPass`, `fillDemoCredentials`, and Quick-Fill test account buttons) from `client/src/pages/auth/LoginPage.jsx`.
- Restored screenshot-aligned `LoginPage.jsx` with 4 role tabs (`Customer`, `Worker`, `Admin`, `B2B`), 1-Click Customer Profiles (5 accounts), 19 Worker Service Domain selector, Admin (`admin2@gmail.com`) & B2B (`b2b@gmail.com`) autofill, and right-side role/demo profile cards wired to real `POST /api/auth/login` JWT sessions (no fake `demo-token-*` fallback).
- Seeded all 26 accounts in `server/prisma/seed.ts` (`admin2@gmail.com`, `b2b@gmail.com`, 5 customers with `customer123`, and 19 verified Senior workers across all 19 service categories with `worker123`) and verified `26/26` live logins via `/api/auth/login`.
- Enhanced `WorkerRegister.jsx` with the full 2-column onboarding layout: Step progress indicator (`1 Basic Info` -> `2 Skills & Experience`), right-side 5-step `How the Process Works` panel + `100% Secure` badge, searchable skill registry across all 19 live catalog categories with icons & selected counts, clickable Experience Level cards, Step 3 `What Happens Next?` + Hub details, and full real backend `/api/auth/register/worker` integration.

## Working Plan — End-to-End 10-Step Workflow Integration (Preserving Existing GPS/Matching Engine)
1. **Schema & Commercial Config (`schema.prisma`, `configService.ts`, `seedCatalogData.ts`, `seed.ts`)**:
   - Add `CustomerWallet` (`balance`, `pendingDue`, `servePoints`) & `WalletTransaction` models; extend `DemoPaymentPurpose` (`VISITING_FEE`, `TIP`) and `DemoPaymentMethod` (`WALLET_DEMO`, `UPI_DEMO`, `CARD_DEMO`); add `preferredPaymentMode`, `subStatus`, `visitingFeeAmount`, `tipAmount` on `Booking`; add `tipAmount`, `workerToCustomerRating`, `workerToCustomerNote`, `workerRatedAt` on `BookingReview`.
   - Set flat `defaultCommissionPct: 25` (`25%` platform commission -> `75%` worker payout on service jobs; `85%` = `₹169` worker credit on `₹199` visiting fee).
   - Seed real wallet balances (`₹2,450`, `₹1,800`, `₹3,200`, `₹950`, `₹4,100`) for the 5 demo customers and add `process.exit(1)` in `seed.ts` error handler.
2. **Backend Wallet, Visiting Fee & Execution APIs (`walletService.ts`, `walletRoutes.ts`, `bookingService.ts`, `executionService.ts`, `paymentService.ts`, `workerRoutes.ts`, `bookingRoutes.ts`)**:
   - Keep `geoService.ts`, `presenceService.ts`, and `matchingService.ts` intact (progressive `4 -> 8 -> 15 km` GPS matching).
   - Add `/api/wallet` endpoints (`GET /`, `POST /topup`, `POST /redeem`, `POST /settle-due`) and block new bookings with `402 VISITING_FEE_DUE` if customer has unpaid `pendingDue > 0`.
   - Keep Start OTP generation & customer reveal strictly on `ARRIVED`; combine `verify-otp` to transition `ARRIVED -> IN_PROGRESS` (Verify & Start); on quotation `REJECTED`, cancel booking (`cancelled_visiting_fee`), mandatorily charge `₹199` (wallet auto-debit or `pendingDue` payable via UPI/Card/Wallet/Cash), and credit `₹169` (`85%`) to `WorkerEarningLedger`.
   - Support completion without End OTP, optional `tipAmount` in customer review, worker-to-customer rating (`POST /api/worker/bookings/:id/rate-customer`), and printable invoice data (`GET /api/bookings/:id/invoice`).
3. **Frontend Customer Workflow (`ServiceBookingPage.jsx`, `LiveTracking.jsx`, `PostServiceReview.jsx`, `CustomerWallet.jsx`, `BookingHistory.jsx`, `App.jsx`)**:
   - Add Payment Mode selector (`Wallet`, `UPI`, `Card`, `Cash`) to `ServiceBookingPage.jsx` + redirect to `/customer/live-tracking/:bookingId`.
   - Create `LiveTracking.jsx` with Standby Radar map, live animated worker marker + route polyline + ETA countdown, `ARRIVED`-only Start OTP card, Before/After proof gallery, Quotation Approve/Decline + mandatory `₹199` settlement prompt, and Review/Invoice CTA.
   - Create `PostServiceReview.jsx` (`/customer/review/:bookingId`) with rating, optional tip, and printable Tax Invoice; wire `CustomerWallet.jsx` to `/api/wallet`.
4. **Frontend Worker Workflow (`WorkerJobRouteMap.jsx`, `WorkerJobs.jsx`, `useSpecializedJobs.js`)**:
   - Create `<WorkerJobRouteMap />` (Leaflet route polyline, Haversine distance, ETA, Google Maps navigation link) and embed in `WorkerJobs.jsx`.
   - Streamline `WorkerJobs.jsx` single-card flow (`Accept/Decline -> En Route -> Arrived -> Verify & Start + Before/After Photo + Revise Estimate -> Complete & Settle -> Confirm Cash -> Rate Customer`) and sync `useSpecializedJobs.js` with real `workerApi.js` category jobs.
5. **Migration, Seed & Verification**:
   - Run `prisma migrate dev`, `prisma:seed`, `npm run build`, and verify end-to-end API + UI lifecycle.

## 10-Step Workflow Verification & Handoff
- Applied Prisma migration `20261129210013_add_wallet_visiting_fee_workflow` (`CustomerWallet`, `WalletTransaction`, `DemoPaymentPurpose.VISITING_FEE`/`TIP`, `DemoPaymentMethod.WALLET_DEMO`/`UPI_DEMO`/`CARD_DEMO`, `Booking` payment mode/subStatus/visitingFee/tip, `BookingReview` tip + worker-to-customer rating).
- Ran `npm --prefix server run prisma:seed`: seeded `defaultCommissionPct: 25` (`25%` flat commission), 114 catalog items, 4 plans, 26 portal accounts, and live DB wallet balances (`₹2,450`, `₹1,800`, `₹3,200`, `₹950`, `₹4,100`) for the 5 demo customers.
- Ran `npm run build`: `vite build` (644 modules) and `tsc` both exited 0.
- Ran live E2E verification (`verify_workflow_e2e.mjs` against live PostgreSQL + Express + Socket.IO):
  - Verified `₹2,450` seeded wallet, `FAST` GPS booking creation (`WALLET_DEMO`), worker GPS online & Socket.IO request delivery, `ACCEPTED` (OTP still locked), `EN_ROUTE -> ARRIVED` (4-digit Start OTP generated & unlocked), wrong OTP rejected (`400`), `Verify & Start` (`autoStart: true` -> `IN_PROGRESS`), `BEFORE_SERVICE`/`AFTER_SERVICE` proofs, quotation `APPROVED`, completion without End OTP, `WALLET_DEMO` settlement with **25% flat commission**, `₹50` Tip + Review, GST Tax Invoice (`/api/bookings/:id/invoice`), and Worker-to-Customer rating.
  - Verified quotation `REJECTED` flow: booking cancelled (`cancelled_visiting_fee`), `₹199` deducted from customer wallet, `₹169` (`85%`) credited to worker ledger, and mandatory `pendingDue` enforcement (`402 VISITING_FEE_DUE` blocking new bookings until settled via `/api/wallet/settle-due`).
  - Synthetic E2E test rows cleaned up and demo seed state restored cleanly.
- Added work-related parts & extra-work quotation presets (`client/src/utils/quotationPresets.js`) in `WorkerJobs.jsx` so service-relevant parts/labour pills appear automatically for 1-click multi-item selection, editable amounts, or custom additions.
