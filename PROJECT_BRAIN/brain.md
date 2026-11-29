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
