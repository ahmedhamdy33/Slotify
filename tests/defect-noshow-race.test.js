const bcrypt = require('bcrypt');
const { describe, it, before, after, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const { createApp } = require('../server/app');
const { query, closePool } = require('../server/db');
const clock = require('../server/utils/clock');
const { cairoWallClockToDate } = require('../server/utils/cairoTime');

/**
 * DEFECT-01 (see Verification Report, section 7): completeFinishedBookings()
 * is invoked as a side effect of simply LISTING an owner's bookings
 * (listOwnerBookings -> ownerService.js), and it flips any CONFIRMED booking
 * whose end_at has passed to COMPLETED -- unconditionally, with no regard for
 * whether the owner has had a chance to mark it NO_SHOW yet.
 *
 * BR-5 / FR-29 say an owner may mark a booking NO_SHOW "after its start
 * time", with no stated cutoff. In practice, the very act of opening the
 * bookings dashboard to find the booking and click "Mark No-Show" (which
 * requires GET /api/owner/bookings) auto-completes it first if end_at has
 * already passed, after which POST .../no-show is rejected with 400
 * BOOKING_NOT_CONFIRMED. The no-show fine can therefore never be applied to
 * a booking the owner did not act on *during* its session window.
 */
describe('DEFECT-01: NO_SHOW blocked by auto-completion race (FR-29, BR-5)', () => {
  const app = createApp();

  let areaId;
  let padelSportId;
  let ownerId;
  let playerId;
  let ownerMobile;
  let playerMobile;
  let venueId;
  let courtId;

  const createdUserIds = [];
  const createdVenueIds = [];
  const createdCourtIds = [];
  const createdBookingIds = [];

  function setCairoClock(dateStr, hhmm) {
    const [hh, mm] = hhmm.split(':').map(Number);
    const instant = cairoWallClockToDate(dateStr, hh * 60 + mm);
    clock.setClock(() => instant);
    return instant;
  }

  async function loginAs(mobile) {
    const res = await request(app).post('/api/auth/login').send({ mobile, password: 'Password123' });
    assert.equal(res.status, 200);
    return res.headers['set-cookie'];
  }

  before(async () => {
    const areaRes = await query(`SELECT id FROM areas LIMIT 1`);
    areaId = areaRes.rows[0].id;
    const sportRes = await query(`SELECT id FROM sports WHERE slug = 'padel' LIMIT 1`);
    padelSportId = sportRes.rows[0].id;

    const hash = await bcrypt.hash('Password123', 10);
    const stamp = String(Date.now()).slice(-7);

    const o1 = await query(
      `INSERT INTO users (name, email, mobile, password_hash, date_of_birth, role, is_verified, is_active, is_deleted)
       VALUES ('Defect01 Owner', $1, $2, $3, '1990-01-01', 'OWNER', TRUE, TRUE, FALSE) RETURNING id`,
      [`defect01-owner-${stamp}@slotify-test.eg`, `0118${stamp}`, hash]
    );
    ownerId = o1.rows[0].id;

    const p1 = await query(
      `INSERT INTO users (name, email, mobile, password_hash, date_of_birth, role, is_verified, is_active, is_deleted)
       VALUES ('Defect01 Player', $1, $2, $3, '1998-01-01', 'PLAYER', TRUE, TRUE, FALSE) RETURNING id`,
      [`defect01-player-${stamp}@slotify-test.eg`, `0158${stamp}`, hash]
    );
    playerId = p1.rows[0].id;
    createdUserIds.push(ownerId, playerId);
    ownerMobile = `0118${stamp}`;
    playerMobile = `0158${stamp}`;
  });

  afterEach(() => {
    clock.resetClock();
  });

  after(async () => {
    clock.resetClock();
    if (createdBookingIds.length > 0) {
      await query(`DELETE FROM payments WHERE booking_id = ANY($1::int[])`, [createdBookingIds]);
      await query(`DELETE FROM bookings WHERE id = ANY($1::int[])`, [createdBookingIds]);
    }
    if (createdCourtIds.length > 0) {
      await query(`DELETE FROM courts WHERE id = ANY($1::int[])`, [createdCourtIds]);
    }
    if (createdVenueIds.length > 0) {
      await query(`DELETE FROM venues WHERE id = ANY($1::int[])`, [createdVenueIds]);
    }
    if (createdUserIds.length > 0) {
      await query(`DELETE FROM users WHERE id = ANY($1::int[])`, [createdUserIds]);
    }
    await closePool();
  });

  it('owner cannot mark NO_SHOW after opening the dashboard once end_at has passed', async () => {
    setCairoClock('2028-09-01', '09:00');
    const ownerCookie = await loginAs(ownerMobile);
    const playerCookie = await loginAs(playerMobile);

    const venueRes = await request(app)
      .post('/api/owner/venues')
      .set('Cookie', ownerCookie)
      .send({ name: 'Defect01 Venue', areaId, address: '1 Test St' });
    venueId = venueRes.body.venue.id;
    createdVenueIds.push(venueId);

    const courtRes = await request(app)
      .post('/api/owner/courts')
      .set('Cookie', ownerCookie)
      .send({
        venueId,
        sportId: padelSportId,
        name: 'Defect01 Court',
        pricePerHour: 300,
        openTime: '08:00',
        closeTime: '23:00'
      });
    courtId = courtRes.body.court.id;
    createdCourtIds.push(courtId);
    await query(`UPDATE courts SET status = 'APPROVED' WHERE id = $1`, [courtId]);

    setCairoClock('2028-09-01', '10:00');
    const bookingRes = await request(app)
      .post('/api/bookings')
      .set('Cookie', playerCookie)
      .send({
        courtId,
        date: '2028-09-01',
        startTime: '14:00',
        durationMinutes: 30,
        paymentMethod: 'CARD',
        paymentOutcome: 'SUCCESS'
      });
    assert.equal(bookingRes.status, 201);
    const bookingId = bookingRes.body.booking.id;
    createdBookingIds.push(bookingId);

    // Move the clock PAST the booking's end time (14:30) before the owner looks at it.
    setCairoClock('2028-09-01', '15:00');

    // The owner opens the bookings dashboard to find the no-show and click the button.
    // This GET alone runs completeFinishedBookings() server-side.
    const dashboardRes = await request(app).get('/api/owner/bookings').set('Cookie', ownerCookie);
    assert.equal(dashboardRes.status, 200);

    // The owner now tries to mark the genuine no-show.
    const noShowRes = await request(app)
      .post(`/api/owner/bookings/${bookingId}/no-show`)
      .set('Cookie', ownerCookie);

    // EXPECTED (per BR-5/FR-29, no stated end-time cutoff): 200, booking -> NO_SHOW, fine applied.
    // ACTUAL (defect): the dashboard GET already auto-completed the booking, so this is
    // rejected with 400 BOOKING_NOT_CONFIRMED and the no-show fine can never be applied.
    assert.equal(
      noShowRes.status,
      200,
      `DEFECT-01 reproduced: expected 200 (NO_SHOW applied) but got ${noShowRes.status} ` +
      `${JSON.stringify(noShowRes.body)}. The booking was silently auto-completed by ` +
      `completeFinishedBookings() when the owner merely opened GET /api/owner/bookings, ` +
      `before they could click "Mark No-Show".`
    );
  });
});
