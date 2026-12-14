# Slotify — Test Plan & Requirement Traceability

This document maps implemented IEEE 830 SRS requirements (`FR-xx`, `NFR-xx`, `BR-x`) to the automated tests in `tests/*.test.js` (`node:test` + `supertest`).

## Automated Requirement Coverage

| Requirement ID | Test File | Test Name |
| :--- | :--- | :--- |
| `FR-01` | `tests/auth.test.js` | `FR-01: rejects weak password, duplicate email, duplicate mobile, and stores hashed password & OTP` |
| `FR-02` | `tests/auth.test.js` | `FR-02: wrong OTP fails, then correct OTP activates the account` |
| `FR-02` | `tests/auth.test.js` | `FR-02: expired OTP (after 5 minutes) is rejected` |
| `FR-03`, `FR-04` | `tests/auth.test.js` | `FR-03 & FR-04: inactive account cannot log in; login succeeds when active, sets httpOnly lax cookie, and logout clears it` |
| `FR-05` | `tests/auth.test.js` | `FR-05: profile view and update works for name, email, and photo` |
| `FR-06` | `tests/auth.test.js` | `FR-06: requireRole and requireAdminType return 403 for the wrong role and 200 for the right role` |
| `FR-07`, `NFR-16` | `tests/courts.test.js` | `FR-07 / NFR-16: lists areas and sports from the database` |
| `FR-08`, `FR-09`, `FR-11`, `FR-12` | `tests/courts.test.js` | `FR-08, FR-09, FR-11, FR-12: each filter (sport, area, min/max price, min rating) works individually and combined, and court details include average rating` |
| `FR-10` | `tests/courts.test.js` | `FR-10: 7-day 30-minute availability grid matches seeded bookings, closed periods, and opening hours exactly` |
| `FR-13`, `FR-32`, `FR-39`, `BR-8`, `BR-11` | `tests/courts.test.js` | `FR-13, FR-32, BR-8, FR-39, BR-11: PENDING, REJECTED, and soft-deleted courts/venues never appear in search or public details` |
| `FR-14`, `FR-15`, `BR-3`, `BR-4` | `tests/bookings.test.js` | `FR-14, FR-15, BR-3, BR-4: quote endpoint computes total price, 15% deposit, and 85% remaining accurately and enforces PLAYER role` |
| `FR-16`, `FR-17`, `BR-1`, `BR-2` | `tests/bookings.test.js` | `FR-16, FR-17, BR-1, BR-2: enforces 30-minute units, 1-hour notice, 7-day horizon, and court opening/closing hours` |
| `FR-16`, `NFR-13` | `tests/database.test.js` | `FR-16 / NFR-13: overlapping CONFIRMED bookings on the same court fail, non-overlapping succeeds` |
| `FR-16`, `FR-18`, `FR-21`, `BR-5`, `BR-7` | `tests/bookings.test.js` | `FR-16, FR-18, FR-21, BR-5, BR-7: two parallel requests for the same slot produce exactly ONE confirmed booking and the other gets "no longer available"` |
| `FR-18`, `FR-19`, `FR-20`, `BR-6` | `tests/bookings.test.js` | `FR-18, FR-19, FR-20, BR-6: simulated payment FAILURE creates NO booking row and keeps the slot AVAILABLE` |
| `FR-22`, `FR-23` | `tests/bookings.test.js` | `FR-22, FR-23: receipt contains all 7 required fields (booking number, court, date, time, total price, deposit paid, remaining amount)` |
| `FR-24`, `FR-25` | `tests/my-bookings.test.js` | `FR-24, FR-25: cancellation after start is refused, finished booking becomes COMPLETED, and My Bookings separates upcoming vs past` |
| `FR-25`, `FR-26`, `FR-28`, `FR-49` | `tests/my-bookings.test.js` | `FR-25, FR-26, FR-28, FR-49: cancel at 6 hours before start returns the deposit, sends cancellation email, and releases the slot` |
| `FR-25`, `FR-27`, `FR-49` | `tests/my-bookings.test.js` | `FR-25, FR-27, FR-49: cancel at 4 hours before start forfeits the deposit and sends cancellation email` |
| `FR-29`, `FR-34`, `FR-35`, `FR-36`, `BR-5` | `tests/owner.test.js` | `FR-34, FR-35, FR-36, FR-29, BR-5: closed periods, manual walk-in bookings, date/status filters, and NO_SHOW 50 EGP fine` |
| `FR-31`, `FR-32`, `FR-33`, `BR-8` | `tests/owner.test.js` | `FR-31, FR-32, BR-8, FR-33: owner creates venue & PENDING court, edits price/hours for future bookings only, and 403 isolates other owners` |
| `FR-37`, `FR-38`, `FR-39`, `FR-47`, `BR-11` | `tests/owner.test.js` | `FR-37, FR-38, FR-39, BR-11, FR-47: revenue report deducts 10% commission, soft-delete guards future bookings, and reviews/complaints work` |
| `FR-41` | `tests/admin.test.js` | `FR-41: Moderator approves and rejects PENDING courts (with reason), emails owner, and approved court appears in search` |
| `FR-44` | `tests/admin.test.js` | `FR-44 & Support Admin: users list is read-only without password_hash and stats return plain numbers for Super Admin` |
| `FR-46` | `tests/admin.test.js` | `FR-46: enforces 403 isolation across MODERATOR, SUPPORT_ADMIN, SUPER_ADMIN, and non-admin roles` |
| `NFR-08` | `tests/hardening.test.js` | `sets Helmet security headers and CSP allowing Google Fonts, Chart.js CDN, and self/data/https images (NFR-08)` |
| `NFR-08` (Rate Limiting) | `tests/hardening.test.js` | `rate-limits /api/auth/login, /api/auth/verify-otp, and /api/auth/resend-otp with HTTP 429 and RATE_LIMIT_EXCEEDED` |
| `NFR-09` | `tests/bookings.test.js` | `NFR-09: player finishes booking in <= 5 UI steps from court page and receipt page is printable` |
| `NFR-11` | `tests/frontend-shell.test.js` | `serves ar.json and en.json with identical translation key coverage (NFR-11)` |
| `NFR-11` (Error Pages) | `tests/hardening.test.js` | `serves bilingual 404 page for unknown web routes and JSON 404 for unknown API routes` |
| `NFR-13` | `tests/database.test.js` | `NFR-13: CANCELLED booking does not block the slot and duration/range CHECK constraints are enforced` |
| `ST-01` (End-to-End) | `tests/system-e2e.test.js` | `System Test - ST-01: Register -> Verify -> Login -> Search -> Book -> Pay -> Receipt -> Cancel` (Steps 1–11) |

### Additional Supporting Suites

- `tests/health.test.js`: `GET /api/health` and root HTML delivery.
- `tests/email.test.js`: Brevo HTTPS API delivery, error handling (`503 EMAIL_SEND_FAILED`), `AbortSignal` timeout, and console fallback.
- `tests/slot-selection.test.js`: Contiguous slot range selection, gap rejection, shrink/clear behavior, and past/under-1-hour slot disabling.

## Requirements Deferred to Future Work

- `FR-40`: Managing admin accounts (create, edit, deactivate, reassign `admin_type`)
- `FR-42`: Removing inappropriate reviews by Moderator
- `FR-43`: Activating or deactivating user accounts by Support Admin
- `FR-45`: Admin UI for editing the platform commission rate
- `FR-48`: Admin complaint management status workflow (`OPEN` → `IN_PROGRESS` → `RESOLVED`)
- `FR-49` (Reminder Job): Scheduled 2-hour booking reminder emails and in-site notifications
- `FR-50`, `FR-51`: Player review and rating submission after `COMPLETED` bookings
- `FR-52`: Favorite courts list
- `FR-53`: Shareable booking summary link
- `FR-54`: Dark mode toggle
- `FR-55`: Promo coupons
- `FR-56`: Find players / open matches
