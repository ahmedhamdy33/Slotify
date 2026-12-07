# Slotify Build Progress

Repository: `ahmedhamdy33/Slotify`

## Phase Checklist

- [x] **Phase 0: Project setup**
- [x] **Phase 1: Database**
- [x] **Phase 2: Accounts and authentication**
- [ ] **Phase 3: Frontend shell**
- [ ] **Phase 4: Court discovery**
- [ ] **Phase 5: Booking and simulated payment**
- [ ] **Phase 6: My Bookings, cancellation and booking history**
- [ ] **Phase 7: Court Owner dashboard**
- [ ] **Phase 8: Admin dashboard**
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
