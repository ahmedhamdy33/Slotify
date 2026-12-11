const bcrypt = require('bcrypt');
const { describe, it, before, after, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const { createApp } = require('../server/app');
const { query, closePool } = require('../server/db');
const clock = require('../server/utils/clock');
const { cairoWallClockToDate } = require('../server/utils/cairoTime');

describe('Phase 7 - Court Owner Dashboard (FR-29, FR-31 to FR-39, FR-47)', () => {
  const app = createApp();

  let areaId;
  let padelSportId;
  let owner1Id;
  let owner2Id;
  let playerId;
  let owner1Mobile;
  let owner2Mobile;
  let playerMobile;
  let savedBrevoKey;
  let savedSmtpHost;

  const createdUserIds = [];
  const createdVenueIds = [];
  const createdCourtIds = [];
  const createdBookingIds = [];
  const createdClosedIds = [];
  const createdReviewIds = [];
  const createdComplaintIds = [];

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
    savedBrevoKey = process.env.BREVO_API_KEY;
    savedSmtpHost = process.env.SMTP_HOST;
    delete process.env.BREVO_API_KEY;
    delete process.env.SMTP_HOST;

    const areaRes = await query(`SELECT id FROM areas LIMIT 1`);
    areaId = areaRes.rows[0].id;

    const sportRes = await query(`SELECT id FROM sports WHERE slug = 'padel' LIMIT 1`);
    padelSportId = sportRes.rows[0].id;

    const hash = await bcrypt.hash('Password123', 10);
    const stamp = String(Date.now()).slice(-7);

    // Create two isolated owners + one isolated player for clean revenue/fines math
    const o1 = await query(
      `INSERT INTO users (name, email, mobile, password_hash, date_of_birth, role, is_verified, is_active, is_deleted)
       VALUES ('Phase7 Owner 1', $1, $2, $3, '1990-01-01', 'OWNER', TRUE, TRUE, FALSE) RETURNING id`,
      [`p7-owner1-${stamp}@slotify-test.eg`, `0117${stamp}`, hash]
    );
    owner1Id = o1.rows[0].id;

    const o2 = await query(
      `INSERT INTO users (name, email, mobile, password_hash, date_of_birth, role, is_verified, is_active, is_deleted)
       VALUES ('Phase7 Owner 2', $1, $2, $3, '1991-01-01', 'OWNER', TRUE, TRUE, FALSE) RETURNING id`,
      [`p7-owner2-${stamp}@slotify-test.eg`, `0127${stamp}`, hash]
    );
    owner2Id = o2.rows[0].id;

    const p1 = await query(
      `INSERT INTO users (name, email, mobile, password_hash, date_of_birth, role, is_verified, is_active, is_deleted)
       VALUES ('Phase7 Player', $1, $2, $3, '1998-01-01', 'PLAYER', TRUE, TRUE, FALSE) RETURNING id`,
      [`p7-player-${stamp}@slotify-test.eg`, `0157${stamp}`, hash]
    );
    playerId = p1.rows[0].id;
    createdUserIds.push(owner1Id, owner2Id, playerId);

    owner1Mobile = `0117${stamp}`;
    owner2Mobile = `0127${stamp}`;
    playerMobile = `0157${stamp}`;
  });

  afterEach(() => {
    clock.resetClock();
  });

  after(async () => {
    if (savedBrevoKey !== undefined) process.env.BREVO_API_KEY = savedBrevoKey;
    if (savedSmtpHost !== undefined) process.env.SMTP_HOST = savedSmtpHost;
    clock.resetClock();

    if (createdComplaintIds.length > 0) {
      await query(`DELETE FROM complaints WHERE id = ANY($1::int[])`, [createdComplaintIds]);
    }
    if (createdReviewIds.length > 0) {
      await query(`DELETE FROM reviews WHERE id = ANY($1::int[])`, [createdReviewIds]);
    }
    if (createdClosedIds.length > 0) {
      await query(`DELETE FROM closed_periods WHERE id = ANY($1::int[])`, [createdClosedIds]);
    }
    if (createdBookingIds.length > 0) {
      await query(`DELETE FROM payments WHERE booking_id = ANY($1::int[])`, [createdBookingIds]);
      await query(`DELETE FROM bookings WHERE id = ANY($1::int[])`, [createdBookingIds]);
    }
    if (createdCourtIds.length > 0) {
      await query(`DELETE FROM closed_periods WHERE court_id = ANY($1::int[])`, [createdCourtIds]);
      await query(`DELETE FROM payments WHERE booking_id IN (SELECT id FROM bookings WHERE court_id = ANY($1::int[]))`, [createdCourtIds]);
      await query(`DELETE FROM bookings WHERE court_id = ANY($1::int[])`, [createdCourtIds]);
      await query(`DELETE FROM courts WHERE id = ANY($1::int[])`, [createdCourtIds]);
    }
    if (createdVenueIds.length > 0) {
      await query(`DELETE FROM venues WHERE id = ANY($1::int[])`, [createdVenueIds]);
    }
    if (createdUserIds.length > 0) {
      await query(`DELETE FROM complaints WHERE user_id = ANY($1::int[])`, [createdUserIds]);
      await query(`DELETE FROM users WHERE id = ANY($1::int[])`, [createdUserIds]);
    }
    await closePool();
  });

  it('FR-31, FR-32, BR-8, FR-33: owner creates venue & PENDING court, edits price/hours for future bookings only, and 403 isolates other owners', async () => {
    setCairoClock('2028-07-01', '09:00');
    const owner1Cookie = await loginAs(owner1Mobile);
    const owner2Cookie = await loginAs(owner2Mobile);
    const playerCookie = await loginAs(playerMobile);

    // Player gets 403 on owner endpoints
    const playerForbidden = await request(app).get('/api/owner/venues').set('Cookie', playerCookie);
    assert.equal(playerForbidden.status, 403);

    // Owner 1 creates venue
    const venueRes = await request(app)
      .post('/api/owner/venues')
      .set('Cookie', owner1Cookie)
      .send({ name: 'Zamalek Padel Club', areaId, address: '12 Brazil St, Zamalek' });
    assert.equal(venueRes.status, 201);
    const venueId = venueRes.body.venue.id;
    createdVenueIds.push(venueId);

    // Owner 2 cannot add a court to Owner 1's venue -> 403
    const crossVenueRes = await request(app)
      .post('/api/owner/courts')
      .set('Cookie', owner2Cookie)
      .send({
        venueId,
        sportId: padelSportId,
        name: 'Hijack Court',
        pricePerHour: 300,
        openTime: '08:00',
        closeTime: '22:00'
      });
    assert.equal(crossVenueRes.status, 403);

    // Owner 1 adds a court -> starts as PENDING and hidden from public search
    const courtRes = await request(app)
      .post('/api/owner/courts')
      .set('Cookie', owner1Cookie)
      .send({
        venueId,
        sportId: padelSportId,
        name: 'Zamalek Court 1',
        pricePerHour: 400,
        openTime: '08:00',
        closeTime: '22:00'
      });
    assert.equal(courtRes.status, 201);
    assert.equal(courtRes.body.court.status, 'PENDING');
    const courtId = courtRes.body.court.id;
    createdCourtIds.push(courtId);

    const publicSearch = await request(app).get('/api/courts');
    assert.equal(publicSearch.body.courts.some((c) => c.id === courtId), false);

    // Approve court for booking tests
    await query(`UPDATE courts SET status = 'APPROVED' WHERE id = $1`, [courtId]);

    // Book 1 hour at 400 EGP/hr
    setCairoClock('2028-07-01', '09:00');
    const oldBooking = await request(app)
      .post('/api/bookings')
      .set('Cookie', playerCookie)
      .send({
        courtId,
        date: '2028-07-02',
        startTime: '14:00',
        durationMinutes: 60,
        paymentMethod: 'CARD',
        paymentOutcome: 'SUCCESS'
      });
    assert.equal(oldBooking.status, 201);
    assert.equal(oldBooking.body.booking.totalPrice, 400);
    createdBookingIds.push(oldBooking.body.booking.id);

    // Owner 2 cannot edit Owner 1's court -> 403
    const crossEdit = await request(app)
      .patch(`/api/owner/courts/${courtId}`)
      .set('Cookie', owner2Cookie)
      .send({ pricePerHour: 999 });
    assert.equal(crossEdit.status, 403);

    // Owner 1 updates price to 600 EGP/hr -> old booking stays 400, new booking gets 600 (FR-33)
    const editRes = await request(app)
      .patch(`/api/owner/courts/${courtId}`)
      .set('Cookie', owner1Cookie)
      .send({ pricePerHour: 600, openTime: '09:00', closeTime: '23:00' });
    assert.equal(editRes.status, 200);
    assert.equal(editRes.body.court.pricePerHour, 600);

    const oldReceipt = await request(app)
      .get(`/api/bookings/${oldBooking.body.booking.id}`)
      .set('Cookie', playerCookie);
    assert.equal(oldReceipt.body.booking.totalPrice, 400);

    const newBooking = await request(app)
      .post('/api/bookings')
      .set('Cookie', playerCookie)
      .send({
        courtId,
        date: '2028-07-02',
        startTime: '16:00',
        durationMinutes: 60,
        paymentMethod: 'INSTAPAY',
        paymentOutcome: 'SUCCESS'
      });
    assert.equal(newBooking.status, 201);
    assert.equal(newBooking.body.booking.totalPrice, 600);
    createdBookingIds.push(newBooking.body.booking.id);

    // Owner 2 cannot see Owner 1's venues
    const o2Venues = await request(app).get('/api/owner/venues').set('Cookie', owner2Cookie);
    assert.equal(o2Venues.status, 200);
    assert.equal(o2Venues.body.venues.some((v) => v.id === venueId), false);
  });

  it('FR-34, FR-35, FR-36, FR-29, BR-5: closed periods, manual walk-in bookings, date/status filters, and NO_SHOW 50 EGP fine', async () => {
    setCairoClock('2028-07-10', '10:00');
    const owner1Cookie = await loginAs(owner1Mobile);
    const owner2Cookie = await loginAs(owner2Mobile);
    const playerCookie = await loginAs(playerMobile);

    const venueRes = await request(app)
      .post('/api/owner/venues')
      .set('Cookie', owner1Cookie)
      .send({ name: 'Maadi Turf Club', areaId, address: '5 Road 9, Maadi' });
    const venueId = venueRes.body.venue.id;
    createdVenueIds.push(venueId);

    const courtRes = await request(app)
      .post('/api/owner/courts')
      .set('Cookie', owner1Cookie)
      .send({
        venueId,
        sportId: padelSportId,
        name: 'Maadi Court A',
        pricePerHour: 500,
        openTime: '08:00',
        closeTime: '23:00'
      });
    const courtId = courtRes.body.court.id;
    createdCourtIds.push(courtId);
    await query(`UPDATE courts SET status = 'APPROVED' WHERE id = $1`, [courtId]);

    setCairoClock('2028-07-10', '10:00');

    // Online booking 14:00 - 15:00
    const onlineRes = await request(app)
      .post('/api/bookings')
      .set('Cookie', playerCookie)
      .send({
        courtId,
        date: '2028-07-10',
        startTime: '14:00',
        durationMinutes: 60,
        paymentMethod: 'CARD',
        paymentOutcome: 'SUCCESS'
      });
    assert.equal(onlineRes.status, 201);
    const onlineBookingId = onlineRes.body.booking.id;
    createdBookingIds.push(onlineBookingId);

    // FR-34: Closed period overlapping 14:00-15:00 fails (409)
    const badClosed = await request(app)
      .post(`/api/owner/courts/${courtId}/closed-periods`)
      .set('Cookie', owner1Cookie)
      .send({ date: '2028-07-10', startTime: '14:30', endTime: '15:30', reason: 'Maintenance' });
    assert.equal(badClosed.status, 409);
    assert.equal(badClosed.body.code, 'OVERLAPS_CONFIRMED_BOOKING');

    // Non-overlapping closed period 12:00-13:00 succeeds
    const okClosed = await request(app)
      .post(`/api/owner/courts/${courtId}/closed-periods`)
      .set('Cookie', owner1Cookie)
      .send({ date: '2028-07-10', startTime: '12:00', endTime: '13:00', reason: 'Net repair' });
    assert.equal(okClosed.status, 201);
    createdClosedIds.push(okClosed.body.closedPeriod.id);

    // FR-35: Manual booking for walk-in 18:00 - 19:00 succeeds and blocks online booking
    const manualRes = await request(app)
      .post('/api/owner/bookings/manual')
      .set('Cookie', owner1Cookie)
      .send({
        courtId,
        date: '2028-07-10',
        startTime: '18:00',
        durationMinutes: 60,
        customerName: 'Walk-in Kareem',
        customerPhone: '01099887766'
      });
    assert.equal(manualRes.status, 201);
    assert.equal(manualRes.body.booking.source, 'MANUAL');
    createdBookingIds.push(manualRes.body.booking.id);

    // Online attempt on 18:00 - 19:00 fails with 409 SLOT_UNAVAILABLE
    const blockedOnline = await request(app)
      .post('/api/bookings')
      .set('Cookie', playerCookie)
      .send({
        courtId,
        date: '2028-07-10',
        startTime: '18:00',
        durationMinutes: 60,
        paymentMethod: 'FAWRY',
        paymentOutcome: 'SUCCESS'
      });
    assert.equal(blockedOnline.status, 409);
    assert.equal(blockedOnline.body.code, 'SLOT_UNAVAILABLE');

    // FR-36: Booking list filtered by date & status
    const filtered = await request(app)
      .get(`/api/owner/bookings?date=2028-07-10&status=CONFIRMED&courtId=${courtId}`)
      .set('Cookie', owner1Cookie);
    assert.equal(filtered.status, 200);
    assert.equal(filtered.body.bookings.length, 2);

    // FR-29: Marking NO_SHOW BEFORE 14:00 start is refused (400)
    const earlyNoShow = await request(app)
      .post(`/api/owner/bookings/${onlineBookingId}/no-show`)
      .set('Cookie', owner1Cookie);
    assert.equal(earlyNoShow.status, 400);
    assert.equal(earlyNoShow.body.code, 'BEFORE_START_TIME');

    // Owner 2 cannot mark Owner 1's booking no-show (403)
    setCairoClock('2028-07-10', '14:15');
    const crossNoShow = await request(app)
      .post(`/api/owner/bookings/${onlineBookingId}/no-show`)
      .set('Cookie', owner2Cookie);
    assert.equal(crossNoShow.status, 403);

    // Owner 1 marks NO_SHOW after start -> deposit FORFEITED, 50 EGP fine added to player
    const finesBeforeRes = await query(`SELECT total_fines FROM users WHERE id = $1`, [playerId]);
    const finesBefore = Number(finesBeforeRes.rows[0].total_fines);

    const noShowRes = await request(app)
      .post(`/api/owner/bookings/${onlineBookingId}/no-show`)
      .set('Cookie', owner1Cookie);
    assert.equal(noShowRes.status, 200);
    assert.equal(noShowRes.body.booking.status, 'NO_SHOW');
    assert.equal(noShowRes.body.booking.depositStatus, 'FORFEITED');
    assert.equal(noShowRes.body.booking.fineAmount, 50);
    assert.equal(noShowRes.body.booking.playerTotalFines, finesBefore + 50);
  });

  it('FR-37, FR-38, FR-39, BR-11, FR-47: revenue report deducts 10% commission, soft-delete guards future bookings, and reviews/complaints work', async () => {
    setCairoClock('2028-08-01', '09:00');
    const owner1Cookie = await loginAs(owner1Mobile);
    const playerCookie = await loginAs(playerMobile);

    const venueRes = await request(app)
      .post('/api/owner/venues')
      .set('Cookie', owner1Cookie)
      .send({ name: 'Heliopolis Arena', areaId, address: '8 Korba St' });
    const venueId = venueRes.body.venue.id;
    createdVenueIds.push(venueId);

    const courtRes = await request(app)
      .post('/api/owner/courts')
      .set('Cookie', owner1Cookie)
      .send({
        venueId,
        sportId: padelSportId,
        name: 'Korba Court',
        pricePerHour: 1000,
        openTime: '08:00',
        closeTime: '23:00'
      });
    const courtId = courtRes.body.court.id;
    createdCourtIds.push(courtId);
    await query(`UPDATE courts SET status = 'APPROVED' WHERE id = $1`, [courtId]);

    setCairoClock('2028-08-01', '09:00');
    const bRes = await request(app)
      .post('/api/bookings')
      .set('Cookie', playerCookie)
      .send({
        courtId,
        date: '2028-08-02',
        startTime: '18:00',
        durationMinutes: 60,
        paymentMethod: 'CARD',
        paymentOutcome: 'SUCCESS'
      });
    assert.equal(bRes.status, 201);
    const bookingId = bRes.body.booking.id;
    createdBookingIds.push(bookingId);

    // FR-37: Revenue report for this court (1000 gross, 100 commission (10%), 900 net)
    const revRes = await request(app)
      .get(`/api/owner/revenue?period=day&courtId=${courtId}`)
      .set('Cookie', owner1Cookie);
    assert.equal(revRes.status, 200);
    assert.equal(revRes.body.totals.grossRevenue, 1000);
    assert.equal(revRes.body.totals.commission, 100);
    assert.equal(revRes.body.totals.netRevenue, 900);
    assert.equal(revRes.body.series.length, 1);
    assert.equal(revRes.body.series[0].label, '2028-08-02');

    // FR-39, BR-11: Soft-delete refused while future CONFIRMED booking exists
    const delBlocked = await request(app)
      .delete(`/api/owner/courts/${courtId}`)
      .set('Cookie', owner1Cookie);
    assert.equal(delBlocked.status, 409);
    assert.equal(delBlocked.body.code, 'COURT_HAS_FUTURE_BOOKINGS');

    // Advance clock past booking end (2028-08-03) and transition to COMPLETED + add a review
    setCairoClock('2028-08-03', '10:00');
    const owner1CookieDay3 = await loginAs(owner1Mobile);
    await request(app).get(`/api/owner/bookings?courtId=${courtId}`).set('Cookie', owner1CookieDay3);

    const revInsert = await query(
      `INSERT INTO reviews (booking_id, court_id, player_id, rating, comment)
       VALUES ($1, $2, $3, 5, 'Top floodlights!') RETURNING id`,
      [bookingId, courtId, playerId]
    );
    createdReviewIds.push(revInsert.rows[0].id);

    // FR-38: Owner sees review
    const ownerReviews = await request(app).get('/api/owner/reviews').set('Cookie', owner1CookieDay3);
    assert.equal(ownerReviews.status, 200);
    assert.ok(ownerReviews.body.reviews.some((r) => r.courtId === courtId && r.rating === 5));

    // Now no future CONFIRMED bookings -> soft-delete succeeds and keeps past booking & review
    const delOk = await request(app)
      .delete(`/api/owner/courts/${courtId}`)
      .set('Cookie', owner1CookieDay3);
    assert.equal(delOk.status, 200);
    assert.equal(delOk.body.isDeleted, true);

    const pastBookingCheck = await query(`SELECT status FROM bookings WHERE id = $1`, [bookingId]);
    assert.equal(pastBookingCheck.rows[0].status, 'COMPLETED');
    const reviewCheck = await query(`SELECT is_deleted FROM reviews WHERE id = $1`, [revInsert.rows[0].id]);
    assert.equal(reviewCheck.rows[0].is_deleted, false);

    // FR-47: Owner submits a complaint
    const compRes = await request(app)
      .post('/api/complaints')
      .set('Cookie', owner1CookieDay3)
      .send({ subject: 'Payout schedule question', description: 'Please clarify monthly payout timing.' });
    assert.equal(compRes.status, 201);
    assert.equal(compRes.body.complaint.status, 'OPEN');
    createdComplaintIds.push(compRes.body.complaint.id);

    const myComps = await request(app).get('/api/complaints').set('Cookie', owner1CookieDay3);
    assert.equal(myComps.status, 200);
    assert.ok(myComps.body.complaints.some((c) => c.id === compRes.body.complaint.id));
  });
});
