# Slotify Build Progress

Repository: `ahmedhamdy33/Slotify`

## Phase Checklist

- [x] **Phase 0: Project setup**
- [x] **Phase 1: Database**
- [x] **Phase 2: Accounts and authentication**
- [x] **Phase 3: Frontend shell**
- [x] **Phase 4: Court discovery**
- [x] **Phase 5: Booking and simulated payment**
- [x] **Phase 6: My Bookings, cancellation and booking history**
- [x] **Phase 7: Court Owner dashboard**
- [x] **Phase 8: Admin dashboard**
- [ ] **Phase 9: Notifications**
- [ ] **Phase 10: Extra features**
- [ ] **Phase 11: Hardening and deployment**

---

## Phase 0: Project setup — Done

### Files Created
- `package.json` (`start`, `dev`, `test`, `migrate`, `seed` scripts; `express`, `dotenv`, `supertest`)
- `package-lock.json`
- `.env.example`
- `.gitignore`
- `README.md`
- `PROGRESS.md`
- `server/app.js` (Express app serving `public/` and `GET /api/health`)
- `server/index.js` (Server entry point configured with `Africa/Cairo` timezone)
- `public/index.html` (Home page shell)
- `public/css/styles.css` (Base stylesheet)
- `public/js/main.js` (Health status check script)
- `db/migrate.js` (Phase 0 placeholder for Phase 1 schema runner)
- `db/seed.js` (Phase 0 placeholder for Phase 1 seed runner)
- `tests/health.test.js` (`node:test` + `supertest` suite for `GET /api/health` and `GET /`)

### Test Results
- `npm test`: 2/2 passing (`GET /api/health` returns 200 with `status: "ok"` and `timezone: "Africa/Cairo"`; `GET /` returns 200 HTML).
- `npm start`: verified `GET /` returns 200 and `GET /api/health` returns 200.

### Known Issues
- None. (`db/migrate.js` and `db/seed.js` are placeholders until Phase 1.)


---

## Phase 1: Database — Done

### Files Created / Updated
- `package.json`, `package-lock.json` (added `pg` and `bcrypt`)
- `server/db.js` (PostgreSQL pool with Neon SSL support and `withTransaction` setting `Africa/Cairo` timezone)
- `db/schema.sql` (12 SRS tables + `platform_settings`, `btree_gist` extension, `EXCLUDE` overlap constraint on `CONFIRMED` bookings, `end_at > start_at` and 30-minute duration `CHECK` constraints, soft-delete flags)
- `db/migrate.js` (executes `db/schema.sql`)
- `db/seed.js` (idempotent reset & seed: 2 areas, 6 sports, 5 users, 2 venues, 3 APPROVED courts, 1 closed period, 3 bookings + payments)
- `README.md` (documented database setup and demo account credentials)
- `tests/database.test.js` (`FR-16` / `NFR-13` exclusion constraint, check constraint, and seed verification tests)

### Test Results
- `npm run migrate` against Neon dev branch: succeeded.
- `npm run seed` run twice consecutively against Neon dev branch: both succeeded without errors.
- `npm test`: 5/5 passing (3 Phase 1 tests + 2 Phase 0 tests).

### Known Issues
- None.


---

## Phase 2: Accounts and authentication — Done

### Files Created / Updated
- `package.json`, `package-lock.json` (added `cookie-parser` and `nodemailer`)
- `server/utils/clock.js` (injectable clock provider for deterministic time testing)
- `server/utils/validation.js` (Egyptian mobile regex `01[0125]\d{8}`, password strength, email, DOB, OTP, photo validation)
- `server/utils/userSerializer.js` (safe public user column list and serializer excluding `password_hash`)
- `server/services/emailService.js` (Nodemailer SMTP transport with console fallback in development + test outbox)
- `server/services/sessionService.js` (HMAC-SHA256 signed `httpOnly`, `sameSite=lax` cookie session management)
- `server/middleware/auth.js` (`attachUser`, `requireAuth`, `requireRole`, `requireAdminType`)
- `server/routes/auth.js` (`POST /api/auth/register`, `POST /api/auth/verify-otp`, `POST /api/auth/resend-otp`, `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`)
- `server/routes/profile.js` (`GET /api/profile`, `PATCH /api/profile`, `PUT /api/profile`)
- `server/app.js` (mounted cookie parser, user attachment, auth/profile routers, API 404 and error handlers)
- `tests/auth.test.js` (`FR-01` through `FR-06` gate tests)

### Test Results
- `npm test`: 11/11 passing across 3 suites (6 Phase 2 auth tests + 3 Phase 1 database tests + 2 Phase 0 health tests).

### Known Issues
- None.


---

## Phase 3: Frontend shell — Done

### Files Created / Updated / Removed
- `package.json` (set `--test-concurrency=1` so DB-backed test suites do not race on shared Neon counts)
- `server/db.js` (added TCP keep-alive, idle pool error handling, and transient `ECONNRESET` retry for Neon serverless connections)
- `public/css/styles.css` (Direction 1 *Mal'ab Nightlines* bilingual RTL/LTR court-line design system using `Cairo` + `Readex Pro`, WCAG AA >= 4.5:1 contrast, `360px` mobile menu + `1280px` desktop layout)
- `public/i18n/ar.json`, `public/i18n/en.json` (complete bilingual UI and error code translations, `NFR-11`)
- `public/js/i18n.js` (Arabic-first language loader, `dir="rtl"` / `dir="ltr"` switcher, `try/catch` around `localStorage`)
- `public/js/api.js` (same-origin cookie-aware JSON fetch wrapper)
- `public/js/validation.js` (browser-side input validation helpers, `NFR-05`)
- `public/js/layout.js` (shared header and footer with role-aware navigation for Guest, Player, Court Owner, and Admin)
- `public/index.html`, `public/js/home.js` (Home page with floodlit hero, inline search strip, Tonight's Scoreboard slot preview, and sport-filtered court timetable)
- `public/login.html`, `public/js/login.js` (Login page)
- `public/register.html`, `public/js/register.js` (Registration page for Player and Court Owner)
- `public/otp.html`, `public/js/otp.js` (6-digit email OTP verification and resend page)
- `public/profile.html`, `public/js/profile.js` (Profile view/edit page with fallback SVG avatar + `alt` text and role workspace summary)
- `public/about.html` (About Us & booking rules page)
- Removed obsolete Phase 0 `public/js/main.js`
- `tests/frontend-shell.test.js` (HTTP 200 checks for all pages/assets, separation of HTML/CSS/JS, and `ar.json`/`en.json` key parity)

### Gate Checklist (Verified in Live Browser at `http://localhost:3000`)

#### 1. Responsive & Bilingual Matrix (`360x800` & `1280x800`, Arabic RTL & English LTR)
| Page | `360 px` AR (`rtl`) | `360 px` EN (`ltr`) | `1280 px` AR (`rtl`) | `1280 px` EN (`ltr`) | Horizontal Scroll | Console Errors |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| `Home` (`/index.html`) | [x] Pass | [x] Pass | [x] Pass | [x] Pass | None (`0 px`) | `0` |
| `Login` (`/login.html`) | [x] Pass | [x] Pass | [x] Pass | [x] Pass | None (`0 px`) | `0` |
| `Register` (`/register.html`) | [x] Pass | [x] Pass | [x] Pass | [x] Pass | None (`0 px`) | `0` |
| `OTP` (`/otp.html`) | [x] Pass | [x] Pass | [x] Pass | [x] Pass | None (`0 px`) | `0` |
| `Profile` (`/profile.html` — Guest & Auth) | [x] Pass | [x] Pass | [x] Pass | [x] Pass | None (`0 px`) | `0` |
| `About Us` (`/about.html`) | [x] Pass | [x] Pass | [x] Pass | [x] Pass | None (`0 px`) | `0` |

#### 2. Role-Based Navigation Verification
- [x] **Guest**: `الرئيسية / Home`, `الملاعب / Courts`, `عن سلوتيفاي / About Us`, `تسجيل الدخول / Log in`, `إنشاء حساب / Create account`
- [x] **Player** (`01000000005`): `الرئيسية / Home`, `الملاعب / Courts`, `حجوزاتي / My Bookings`, `حسابي / Profile`, `عن سلوتيفاي / About Us`, role chip + `تسجيل الخروج / Log out`
- [x] **Court Owner** (`01000000004`): `الرئيسية / Home`, `لوحة المالك / Owner Dashboard`, `حسابي / Profile`, `عن سلوتيفاي / About Us`, role chip + `تسجيل الخروج / Log out`
- [x] **Admin** (`01000000001`): `الرئيسية / Home`, `لوحة الإدارة / Admin Dashboard`, `حسابي / Profile`, `عن سلوتيفاي / About Us`, role chip (`مشرف عام / Super Admin`) + `تسجيل الخروج / Log out`

### Test Results
- `npm test`: 20/20 passing across 4 suites (9 Phase 3 frontend shell tests + 6 Phase 2 auth tests + 3 Phase 1 database tests + 2 Phase 0 health tests).

### Known Issues
- None.


---

## Phase 4: Court discovery — Done

### Files Created / Updated
- `server/utils/cairoTime.js` (`Africa/Cairo` IANA timezone date/wall-clock conversion helpers supporting standard UTC+2 and DST UTC+3)
- `server/routes/catalog.js` (`GET /api/areas` and `GET /api/sports`, `FR-07`, `NFR-16`)
- `server/routes/courts.js` (`GET /api/courts` with combinable `sport`, `area`, `minPrice`, `maxPrice`, `minRating` filters excluding `PENDING`/`REJECTED`/deleted courts and venues; `GET /api/courts/:id` with average rating and reviews; `GET /api/courts/:id/availability` 7-day 30-minute `AVAILABLE`/`BOOKED`/`CLOSED` grid, `FR-08`–`FR-13`)
- `server/app.js` (mounted `/api` catalog router and `/api/courts` router)
- `public/search.html`, `public/js/search.js` (Search & filter page)
- `public/court.html`, `public/js/court.js` (Court Details page with 7-day 30-minute availability grid and Guest login/register prompt)
- `public/index.html`, `public/js/home.js` (wired Home search and court timetable to live database areas, sports, and approved courts)
- `public/js/layout.js` (linked Guest and Player `Courts` navigation to `/search.html`)
- `public/js/login.js` (added safe `?next=/...` post-login redirect back to Court Details)
- `public/css/styles.css` (filter bar, court details header, and 7-day 30-minute availability grid styles)
- `public/i18n/ar.json`, `public/i18n/en.json` (added bilingual `search`, `court`, and discovery error keys)
- `tests/courts.test.js` (`FR-07` through `FR-13` gate tests)
- `tests/frontend-shell.test.js` (included `/search.html`, `/court.html`, `/js/search.js`, `/js/court.js`, and new i18n namespaces)

### Test Results
- `npm test`: 26/26 passing across 5 suites (4 Phase 4 court discovery tests + 11 Phase 3 frontend shell tests + 6 Phase 2 auth tests + 3 Phase 1 database tests + 2 Phase 0 health tests).

### Known Issues
- None.


---

## Phase 5: Booking and simulated payment — Done

### Files Created / Updated
- `server/db.js` (hardened `withTransaction` stale socket cleanup/retry on `ECONNRESET`)
- `server/services/emailService.js` (added `sendBookingConfirmationEmail`, `FR-21`, `FR-49`)
- `server/services/bookingService.js` (`BR-1` to `BR-7` validation, quote math with 15% deposit & remaining balance, atomic transaction creating `CONFIRMED` booking + `SUCCESS` payment, `FAILURE` no-booking path, `23P01` parallel race handling returning `"This slot is no longer available"`, and receipt lookup)
- `server/routes/bookings.js` (`GET/POST /api/bookings/quote`, `POST /api/bookings`, `GET /api/bookings/:id`)
- `server/app.js` (mounted `/api/bookings`)
- `public/booking.html`, `public/js/booking.js` (Booking review & duration quote page)
- `public/payment.html`, `public/js/payment.js` (Simulated payment page with `Card`, `Vodafone Cash`, `InstaPay`, `Fawry` and `SUCCESS`/`FAILURE` choices)
- `public/receipt.html`, `public/js/receipt.js` (Printable confirmation receipt showing booking number, court, date, time, total price, deposit paid, and remaining amount)
- `public/css/styles.css` (quote breakdown, payment choices, and `@media print` receipt styles)
- `public/i18n/ar.json`, `public/i18n/en.json` (bilingual `booking`, `payment`, `receipt`, and booking error translations)
- `tests/bookings.test.js` (`FR-14` through `FR-23`, `BR-1` through `BR-7`, and `NFR-09` <= 5-step flow tests)
- `tests/frontend-shell.test.js` (included `/booking.html`, `/payment.html`, `/receipt.html`, scripts, and i18n keys)

### Test Results
- `npm test`: 35/35 passing across 6 suites (6 Phase 5 booking/payment/race/receipt tests + 4 Phase 4 court discovery tests + 14 Phase 3 frontend shell tests + 6 Phase 2 auth tests + 3 Phase 1 database tests + 2 Phase 0 health tests).

### Known Issues
- None.


---

## Phase 6: My Bookings, cancellation and booking history — Done

### Files Created / Updated
- `server/services/bookingService.js` (added `completeFinishedBookings`, `listPlayerBookings` separating upcoming vs past history `FR-24`, and `cancelPlayerBooking` enforcing the 5-hour `RETURNED`/`FORFEITED` deposit rule and refusal after start `FR-25`–`FR-28`)
- `server/services/emailService.js` (added `sendBookingCancellationEmail`, `FR-49`)
- `server/routes/bookings.js` (`GET /api/bookings`, `GET /api/bookings/my`, `POST /api/bookings/:id/cancel`)
- `public/my-bookings.html`, `public/js/my-bookings.js` (`My Bookings` page showing upcoming reservations with inline 5-hour deposit-outcome cancellation confirmation and past/cancelled history)
- `public/js/layout.js` (linked Player `My Bookings` navigation to `/my-bookings.html`)
- `public/receipt.html` (added `View My Bookings` shortcut)
- `public/css/styles.css` (booking status tags and cancellation action styles)
- `public/i18n/ar.json`, `public/i18n/en.json` (bilingual `myBookings` section and cancellation error codes)
- `tests/my-bookings.test.js` (injectable-clock gate tests for 6-hour `RETURNED`, 4-hour `FORFEITED`, refusal after start, slot release, and `COMPLETED` transition)
- `tests/frontend-shell.test.js` (included `/my-bookings.html`, `/js/my-bookings.js`, and `myBookings` i18n parity)

### Test Results
- `npm test`: 39/39 passing across 7 suites (3 Phase 6 My Bookings/cancellation/completion tests + 6 Phase 5 booking/payment/race tests + 4 Phase 4 court discovery tests + 15 Phase 3 frontend shell tests + 6 Phase 2 auth tests + 3 Phase 1 database tests + 2 Phase 0 health tests).

### Known Issues
- None.


---

## Phase 7: Court Owner dashboard — Done

### Files Created / Updated
- `server/services/ownerService.js` (venue & court CRUD with `PENDING` status and future-only price/hours updates `FR-31`–`FR-33`, closed periods rejecting overlaps with `CONFIRMED` bookings `FR-34`, manual walk-in bookings `FR-35`, date/status booking filters `FR-36`, `NO_SHOW` marking with 50 EGP fine `FR-29`/`BR-5`, day/week/month revenue report with commission deducted `FR-37`, reviews `FR-38`, soft-delete guard `FR-39`/`BR-11`, and 403 ownership isolation)
- `server/routes/owner.js` (`requireRole('OWNER')` endpoints under `/api/owner/*`)
- `server/routes/complaints.js` (`POST /api/complaints`, `GET /api/complaints` for Player and Owner, `FR-47`)
- `server/app.js` (mounted `/api/owner` and `/api/complaints`)
- `public/owner.html`, `public/js/owner.js` (Court Owner dashboard with Venues & Courts, Bookings & Walk-ins, Closed Periods, Revenue Report using Chart.js CDN, and Reviews & Complaints tabs)
- `public/js/layout.js` (linked Court Owner `Owner Dashboard` navigation to `/owner.html`)
- `public/css/styles.css` (dashboard tabs, KPI grid, data table, and court status badge styles)
- `public/i18n/ar.json`, `public/i18n/en.json` (bilingual `owner` section and owner error codes)
- `tests/owner.test.js` (`FR-29`, `FR-31`–`FR-39`, `FR-47`, revenue commission math, and 403 ownership isolation gate tests)
- `tests/frontend-shell.test.js` (included `/owner.html`, `/js/owner.js`, and `owner` i18n parity)

### Test Results
- `npm test`: 51/51 passing across 10 suites (3 Phase 7 owner tests + 4 slot-selection tests + 4 email tests + 3 Phase 6 tests + 6 Phase 5 tests + 4 Phase 4 tests + 16 Phase 3 tests + 6 Phase 2 tests + 3 Phase 1 tests + 2 Phase 0 tests).

### Known Issues
- None.


---

## Phase 8: Minimal Admin dashboard — Done

### Files Created / Updated
- `server/services/emailService.js` (added `sendCourtModerationEmail` notifying court owners on approval/rejection, `FR-41`)
- `server/services/adminService.js` (`listPendingCourts`, `moderateCourt` with required rejection reason, `listUsersReadOnly`, and `getPlatformStats` plain totals)
- `server/routes/admin.js` (`GET /api/admin/courts/pending`, `POST /api/admin/courts/:id/approve`, `POST /api/admin/courts/:id/reject`, `GET /api/admin/users`, `GET /api/admin/stats` guarded by `requireAdminType`)
- `server/app.js` (mounted `/api/admin`)
- `public/admin.html`, `public/js/admin.js` (role-scoped Admin dashboard: plain KPI stats for `SUPER_ADMIN`, pending courts moderation for `MODERATOR`/`SUPER_ADMIN`, read-only users table for `SUPPORT_ADMIN`/`SUPER_ADMIN`)
- `public/js/layout.js` (linked Admin `Admin Dashboard` navigation to `/admin.html`)
- `public/i18n/ar.json`, `public/i18n/en.json` (bilingual `admin` section and moderation error keys)
- `README.md`, `PROGRESS.md` (added `Future Work` section for deferred admin capabilities)
- `tests/admin.test.js` (`FR-41`, `FR-44`, and `FR-46` 403 isolation tests across `MODERATOR`, `SUPPORT_ADMIN`, `SUPER_ADMIN`, `PLAYER`, `OWNER`, and Guest)
- `tests/frontend-shell.test.js` (included `/admin.html`, `/js/admin.js`, and `admin` i18n parity)

### Future Work (Deferred Admin Scope)
- Managing admins (`FR-40`)
- Removing reviews (`FR-42`)
- Activating/deactivating users (`FR-43`)
- Complaint management screens (`FR-48`)
- Commission rate editing UI (`FR-45`)

### Test Results
- `npm test`: 66/66 passing across 12 suites.

### Known Issues
- None.

---

## Delivery Readiness (Phase 9+ Skipped) — Done

### Changes
- Updated `README.md` with Live Demo deployed URL placeholder, complete local run steps (`npm install`, `.env`, `migrate`, `seed`, `start`, `test`), demo accounts table, and the full **Future Work** list (covering skipped Phase 9–11 and deferred admin/payment features).
- Verified `.env.example` documents all environment variables (`PORT`, `HOST`, `NODE_ENV`, `TZ`, `DATABASE_URL`, `DB_SSL`, `SESSION_SECRET`, `BREVO_API_KEY`, `MAIL_FROM_EMAIL`, `MAIL_FROM_NAME`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`) with no real secrets.
- Audited repository for temporary files, screenshots, unused code, and empty folders; kept `docs/diagrams/` and `Slotify project SRS.pdf` untouched. Flagged `.agents/` and `public/images/slotify-icon-512.png` for user confirmation before deletion.

### Test Results
- `npm test`: 66/66 passing across 12 suites.

### Known Issues
- None.

---

## Phase 11: Hardening — Done

### Files Created / Updated
- `package.json`, `package-lock.json` (installed `helmet` and `express-rate-limit`)
- `server/middleware/rateLimit.js` (`createAuthRateLimiter` for login, OTP verify, and OTP resend: 10 attempts per 15 minutes per IP, HTTP 429 `RATE_LIMIT_EXCEEDED`, skipped in test runs unless explicitly enabled)
- `server/app.js` (configured `helmet` CSP allowing Google Fonts, Chart.js CDN, and `'self'`/`data:`/`https:` images without inline scripts/styles; mounted auth rate limiters; added bilingual `404.html` and friendly `500` handling without stack traces)
- `public/404.html`, `public/error.html` (bilingual error pages using shared header/footer and i18n)
- `public/i18n/ar.json`, `public/i18n/en.json` (added `notFound`, `errorPage`, `RATE_LIMIT_EXCEEDED`, `NOT_FOUND`, and `INTERNAL_ERROR` keys)
- `docs/test-plan.md` (requirement traceability table mapping `FR-xx`/`NFR-xx`/`BR-x` to automated tests plus deferred Future Work list)
- `README.md` (added **Security** section documenting Helmet CSP and auth rate limiting)
- `tests/hardening.test.js`, `tests/frontend-shell.test.js` (Phase 11 security header, rate-limit 429, and bilingual error page tests)

### Test Results
- `npm test`: 72/72 passing across 13 suites.

### Known Issues
- None.
