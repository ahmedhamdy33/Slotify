const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const { createApp } = require('../server/app');
const { query, closePool } = require('../server/db');
const { formatCairoDate, formatCairoTime, cairoWallClockToDate } = require('../server/utils/cairoTime');

describe('Phase 4 - Court Discovery & 7-Day Availability Grid (FR-07 to FR-13)', () => {
  const app = createApp();

  let nasrCityAreaId;
  let dokkiAreaId;
  let padelSportId;
  let ownerId;
  let playerId;
  let hubVenueId;
  let padelCourtId;
  let basketballCourtId;

  const tempCourtIds = [];
  const tempVenueIds = [];
  const tempBookingIds = [];
  const tempReviewIds = [];
  const tempClosedIds = [];

  before(async () => {
    const areasRes = await query(`SELECT id, name FROM areas WHERE name IN ('Nasr City', 'Dokki')`);
    nasrCityAreaId = areasRes.rows.find((a) => a.name === 'Nasr City').id;
    dokkiAreaId = areasRes.rows.find((a) => a.name === 'Dokki').id;

    const sportRes = await query(`SELECT id FROM sports WHERE slug = 'padel' LIMIT 1`);
    padelSportId = sportRes.rows[0].id;

    const ownerRes = await query(`SELECT id FROM users WHERE LOWER(email) = 'owner@slotify.eg' LIMIT 1`);
    ownerId = ownerRes.rows[0].id;

    const playerRes = await query(`SELECT id FROM users WHERE LOWER(email) = 'player@slotify.eg' LIMIT 1`);
    playerId = playerRes.rows[0].id;

    const venueRes = await query(`SELECT id FROM venues WHERE name = 'Cairo Sports Hub' AND is_deleted = FALSE LIMIT 1`);
    hubVenueId = venueRes.rows[0].id;

    const courtsRes = await query(
      `SELECT id, name FROM courts WHERE name IN ('Padel Court A', 'Nile Basketball Court') AND is_deleted = FALSE`
    );
    padelCourtId = courtsRes.rows.find((c) => c.name === 'Padel Court A').id;
    basketballCourtId = courtsRes.rows.find((c) => c.name === 'Nile Basketball Court').id;
  });

  after(async () => {
    if (tempClosedIds.length > 0) {
      await query(`DELETE FROM closed_periods WHERE id = ANY($1::int[])`, [tempClosedIds]);
    }
    if (tempReviewIds.length > 0) {
      await query(`DELETE FROM reviews WHERE id = ANY($1::int[])`, [tempReviewIds]);
    }
    if (tempBookingIds.length > 0) {
      await query(`DELETE FROM bookings WHERE id = ANY($1::int[])`, [tempBookingIds]);
    }
    if (tempCourtIds.length > 0) {
      await query(`DELETE FROM courts WHERE id = ANY($1::int[])`, [tempCourtIds]);
    }
    if (tempVenueIds.length > 0) {
      await query(`DELETE FROM venues WHERE id = ANY($1::int[])`, [tempVenueIds]);
    }
    await closePool();
  });

  it('FR-07 / NFR-16: lists areas and sports from the database', async () => {
    const [areasRes, sportsRes] = await Promise.all([
      request(app).get('/api/areas'),
      request(app).get('/api/sports')
    ]);

    assert.equal(areasRes.status, 200);
    const areaNames = areasRes.body.areas.map((a) => a.name);
    assert.ok(areaNames.includes('Nasr City'));
    assert.ok(areaNames.includes('Dokki'));

    assert.equal(sportsRes.status, 200);
    const sportSlugs = sportsRes.body.sports.map((s) => s.slug);
    for (const expected of ['padel', 'football', 'volleyball', 'tennis', 'table-tennis', 'basketball']) {
      assert.ok(sportSlugs.includes(expected), `Missing sport ${expected}`);
    }
  });

  it('FR-08, FR-09, FR-11, FR-12: each filter (sport, area, min/max price, min rating) works individually and combined, and court details include average rating', async () => {
    // Seed temporary reviews on Padel Court A (ratings 5 and 4 -> avg 4.5, plus a soft-deleted 1 that must be ignored)
    const b1 = await query(
      `INSERT INTO bookings (
         booking_number, court_id, player_id, start_at, end_at, status, source,
         price_per_hour, total_price, deposit_amount, deposit_status
       )
       VALUES ($1, $2, $3, '2026-01-10T10:00:00+02:00', '2026-01-10T11:00:00+02:00', 'COMPLETED', 'ONLINE', 400, 400, 60, 'PAID')
       RETURNING id`,
      [`SLT-REV1-${Date.now()}`, padelCourtId, playerId]
    );
    const b2 = await query(
      `INSERT INTO bookings (
         booking_number, court_id, player_id, start_at, end_at, status, source,
         price_per_hour, total_price, deposit_amount, deposit_status
       )
       VALUES ($1, $2, $3, '2026-01-11T10:00:00+02:00', '2026-01-11T11:00:00+02:00', 'COMPLETED', 'ONLINE', 400, 400, 60, 'PAID')
       RETURNING id`,
      [`SLT-REV2-${Date.now()}`, padelCourtId, playerId]
    );
    const b3 = await query(
      `INSERT INTO bookings (
         booking_number, court_id, player_id, start_at, end_at, status, source,
         price_per_hour, total_price, deposit_amount, deposit_status
       )
       VALUES ($1, $2, $3, '2026-01-12T10:00:00+02:00', '2026-01-12T11:00:00+02:00', 'COMPLETED', 'ONLINE', 400, 400, 60, 'PAID')
       RETURNING id`,
      [`SLT-REV3-${Date.now()}`, padelCourtId, playerId]
    );
    tempBookingIds.push(b1.rows[0].id, b2.rows[0].id, b3.rows[0].id);

    const r1 = await query(
      `INSERT INTO reviews (booking_id, court_id, player_id, rating, comment, is_deleted)
       VALUES ($1, $2, $3, 5, 'Great turf and lighting', FALSE) RETURNING id`,
      [b1.rows[0].id, padelCourtId, playerId]
    );
    const r2 = await query(
      `INSERT INTO reviews (booking_id, court_id, player_id, rating, comment, is_deleted)
       VALUES ($1, $2, $3, 4, 'Clean glass walls', FALSE) RETURNING id`,
      [b2.rows[0].id, padelCourtId, playerId]
    );
    const rDeleted = await query(
      `INSERT INTO reviews (booking_id, court_id, player_id, rating, comment, is_deleted)
       VALUES ($1, $2, $3, 1, 'Removed spam review', TRUE) RETURNING id`,
      [b3.rows[0].id, padelCourtId, playerId]
    );
    tempReviewIds.push(r1.rows[0].id, r2.rows[0].id, rDeleted.rows[0].id);

    // 1. Sport filter
    const bySport = await request(app).get('/api/courts?sport=padel');
    assert.equal(bySport.status, 200);
    assert.ok(bySport.body.courts.length >= 1);
    assert.ok(bySport.body.courts.every((c) => c.sport.slug === 'padel'));

    // 2. Area filter
    const byArea = await request(app).get(`/api/courts?area=${dokkiAreaId}`);
    assert.equal(byArea.status, 200);
    assert.ok(byArea.body.courts.length >= 1);
    assert.ok(byArea.body.courts.every((c) => c.area.id === dokkiAreaId));

    // 3. Price range filter (380..450 matches 400 EGP Padel Court A, excludes 350 and 500)
    const byPrice = await request(app).get('/api/courts?minPrice=380&maxPrice=450');
    assert.equal(byPrice.status, 200);
    assert.ok(byPrice.body.courts.some((c) => c.id === padelCourtId));
    assert.ok(byPrice.body.courts.every((c) => c.pricePerHour >= 380 && c.pricePerHour <= 450));

    // Invalid price range rejected with 400
    const badRange = await request(app).get('/api/courts?minPrice=600&maxPrice=300');
    assert.equal(badRange.status, 400);
    assert.equal(badRange.body.code, 'INVALID_PRICE_RANGE');

    // 4. Minimum rating filter (avg is 4.5, so minRating=4.5 includes Padel Court A; minRating=4.8 excludes it)
    const byRatingHit = await request(app).get('/api/courts?minRating=4.5');
    assert.equal(byRatingHit.status, 200);
    assert.ok(byRatingHit.body.courts.some((c) => c.id === padelCourtId));

    const byRatingMiss = await request(app).get('/api/courts?minRating=4.8');
    assert.equal(byRatingMiss.status, 200);
    assert.ok(!byRatingMiss.body.courts.some((c) => c.id === padelCourtId));

    // 5. All filters combined
    const combined = await request(app).get(
      `/api/courts?sport=padel&area=${nasrCityAreaId}&minPrice=390&maxPrice=410&minRating=4.5`
    );
    assert.equal(combined.status, 200);
    assert.equal(combined.body.courts.length, 1);
    assert.equal(combined.body.courts[0].id, padelCourtId);
    assert.equal(combined.body.courts[0].averageRating, 4.5);
    assert.equal(combined.body.courts[0].reviewCount, 2);

    // 6. Court details endpoint returns averageRating = 4.5 and excludes soft-deleted review
    const detail = await request(app).get(`/api/courts/${padelCourtId}`);
    assert.equal(detail.status, 200);
    assert.equal(detail.body.court.id, padelCourtId);
    assert.equal(detail.body.court.averageRating, 4.5);
    assert.equal(detail.body.court.reviewCount, 2);
    assert.equal(detail.body.court.reviews.length, 2);
  });

  it('FR-13, FR-32, BR-8, FR-39, BR-11: PENDING, REJECTED, and soft-deleted courts/venues never appear in search or public details', async () => {
    const pendingRes = await query(
      `INSERT INTO courts (venue_id, sport_id, name, price_per_hour, open_time, close_time, status, is_deleted)
       VALUES ($1, $2, 'Pending Test Court', 420, '09:00', '22:00', 'PENDING', FALSE) RETURNING id`,
      [hubVenueId, padelSportId]
    );
    const rejectedRes = await query(
      `INSERT INTO courts (venue_id, sport_id, name, price_per_hour, open_time, close_time, status, rejection_reason, is_deleted)
       VALUES ($1, $2, 'Rejected Test Court', 420, '09:00', '22:00', 'REJECTED', 'Incomplete photos', FALSE) RETURNING id`,
      [hubVenueId, padelSportId]
    );
    const deletedRes = await query(
      `INSERT INTO courts (venue_id, sport_id, name, price_per_hour, open_time, close_time, status, is_deleted)
       VALUES ($1, $2, 'Deleted Test Court', 420, '09:00', '22:00', 'APPROVED', TRUE) RETURNING id`,
      [hubVenueId, padelSportId]
    );
    const deletedVenueRes = await query(
      `INSERT INTO venues (owner_id, area_id, name, address, is_deleted)
       VALUES ($1, $2, 'Deleted Venue', '10 Test St', TRUE) RETURNING id`,
      [ownerId, nasrCityAreaId]
    );
    tempVenueIds.push(deletedVenueRes.rows[0].id);

    const courtInDeletedVenue = await query(
      `INSERT INTO courts (venue_id, sport_id, name, price_per_hour, open_time, close_time, status, is_deleted)
       VALUES ($1, $2, 'Court In Deleted Venue', 420, '09:00', '22:00', 'APPROVED', FALSE) RETURNING id`,
      [deletedVenueRes.rows[0].id, padelSportId]
    );

    const hiddenIds = [
      pendingRes.rows[0].id,
      rejectedRes.rows[0].id,
      deletedRes.rows[0].id,
      courtInDeletedVenue.rows[0].id
    ];
    tempCourtIds.push(...hiddenIds);

    const searchRes = await request(app).get('/api/courts');
    assert.equal(searchRes.status, 200);
    const returnedIds = new Set(searchRes.body.courts.map((c) => c.id));

    for (const hiddenId of hiddenIds) {
      assert.equal(returnedIds.has(hiddenId), false, `Hidden court ${hiddenId} leaked into search`);
      const detailRes = await request(app).get(`/api/courts/${hiddenId}`);
      assert.equal(detailRes.status, 404);
      const availRes = await request(app).get(`/api/courts/${hiddenId}/availability`);
      assert.equal(availRes.status, 404);
    }
  });

  it('FR-10: 7-day 30-minute availability grid matches seeded bookings, closed periods, and opening hours exactly', async () => {
    // 1. Inspect seeded booking SLT-1001 on Padel Court A (open 08:00 - 23:00 -> 30 slots/day)
    const seededBookingRes = await query(
      `SELECT start_at, end_at FROM bookings WHERE booking_number = 'SLT-1001' AND court_id = $1 LIMIT 1`,
      [padelCourtId]
    );
    assert.equal(seededBookingRes.rows.length, 1, 'Expected seeded booking SLT-1001');
    const bookingStart = new Date(seededBookingRes.rows[0].start_at);
    const bookingEnd = new Date(seededBookingRes.rows[0].end_at);
    const bookingDateStr = formatCairoDate(bookingStart);
    assert.equal(formatCairoTime(bookingStart), '18:00');
    assert.equal(formatCairoTime(bookingEnd), '19:00');

    // Fetch all active bookings & closed periods on Padel Court A for that date to compare 1:1
    const padelAvail = await request(app).get(
      `/api/courts/${padelCourtId}/availability?date=${bookingDateStr}`
    );
    assert.equal(padelAvail.status, 200);
    assert.equal(padelAvail.body.days.length, 7);
    assert.equal(padelAvail.body.openTime, '08:00');
    assert.equal(padelAvail.body.closeTime, '23:00');

    const day0 = padelAvail.body.days[0];
    assert.equal(day0.date, bookingDateStr);
    // 08:00 to 23:00 in 30-min increments = 15 hours * 2 = 30 slots
    assert.equal(day0.slots.length, 30);
    assert.equal(day0.slots[0].startTime, '08:00');
    assert.equal(day0.slots[29].endTime, '23:00');

    // Query exact DB bookings/closed periods for Padel Court A across the 7-day window
    const winStart = day0.slots[0].startAt;
    const winEnd = padelAvail.body.days[6].slots[29].endAt;
    const [dbPadelBookings, dbPadelClosed] = await Promise.all([
      query(
        `SELECT start_at, end_at FROM bookings WHERE court_id = $1 AND status <> 'CANCELLED' AND start_at < $3 AND end_at > $2`,
        [padelCourtId, winStart, winEnd]
      ),
      query(
        `SELECT start_at, end_at FROM closed_periods WHERE court_id = $1 AND start_at < $3 AND end_at > $2`,
        [padelCourtId, winStart, winEnd]
      )
    ]);

    for (const day of padelAvail.body.days) {
      for (const slot of day.slots) {
        const sMs = new Date(slot.startAt).getTime();
        const eMs = new Date(slot.endAt).getTime();
        const isBooked = dbPadelBookings.rows.some(
          (b) => new Date(b.start_at).getTime() < eMs && new Date(b.end_at).getTime() > sMs
        );
        const isClosed = dbPadelClosed.rows.some(
          (cp) => new Date(cp.start_at).getTime() < eMs && new Date(cp.end_at).getTime() > sMs
        );
        const expectedStatus = isBooked ? 'BOOKED' : isClosed ? 'CLOSED' : 'AVAILABLE';
        assert.equal(
          slot.status,
          expectedStatus,
          `Mismatch on Padel Court A ${day.date} ${slot.startTime}`
        );
      }
    }

    // Explicitly confirm 18:00-18:30 and 18:30-19:00 on SLT-1001's date are BOOKED
    const slot1800 = day0.slots.find((s) => s.startTime === '18:00');
    const slot1830 = day0.slots.find((s) => s.startTime === '18:30');
    assert.equal(slot1800.status, 'BOOKED');
    assert.equal(slot1830.status, 'BOOKED');

    // 2. Inspect seeded closed period on Nile Basketball Court (open 10:00 - 22:00 -> 24 slots/day)
    const seededClosedRes = await query(
      `SELECT start_at, end_at FROM closed_periods
       WHERE court_id = $1 AND reason = 'Scheduled court surface maintenance'
       LIMIT 1`,
      [basketballCourtId]
    );
    assert.equal(seededClosedRes.rows.length, 1, 'Expected seeded maintenance closed period');
    const closedStart = new Date(seededClosedRes.rows[0].start_at);
    const closedDateStr = formatCairoDate(closedStart);
    assert.equal(formatCairoTime(closedStart), '12:00');

    const bballAvail = await request(app).get(
      `/api/courts/${basketballCourtId}/availability?date=${closedDateStr}`
    );
    assert.equal(bballAvail.status, 200);
    assert.equal(bballAvail.body.days.length, 7);
    assert.equal(bballAvail.body.openTime, '10:00');
    assert.equal(bballAvail.body.closeTime, '22:00');

    const bballDay0 = bballAvail.body.days[0];
    assert.equal(bballDay0.slots.length, 24);
    assert.equal(bballDay0.slots[0].startTime, '10:00');
    assert.equal(bballDay0.slots[23].endTime, '22:00');

    const slot1200 = bballDay0.slots.find((s) => s.startTime === '12:00');
    const slot1230 = bballDay0.slots.find((s) => s.startTime === '12:30');
    const slot1300 = bballDay0.slots.find((s) => s.startTime === '13:00');
    assert.equal(slot1200.status, 'CLOSED');
    assert.equal(slot1230.status, 'CLOSED');
    assert.equal(slot1300.status, 'AVAILABLE');
  });

  it('FR-08, FR-10: date filter excludes courts with no AVAILABLE slots on that date, combines with sport, and rejects invalid date with 400 INVALID_DATE', async () => {
    // Pick a far-future date with no seeded bookings/closed periods
    const testDate = '2029-05-15';

    // Close Padel Court A for the entire Cairo day
    const dayStart = cairoWallClockToDate(testDate, 0);
    const dayEnd = cairoWallClockToDate(testDate, 1440);
    const closedInsert = await query(
      `INSERT INTO closed_periods (court_id, start_at, end_at, reason)
       VALUES ($1, $2, $3, 'Full day event')
       RETURNING id`,
      [padelCourtId, dayStart, dayEnd]
    );
    tempClosedIds.push(closedInsert.rows[0].id);

    // 1. date filter alone excludes closed Padel Court A but includes available Nile Basketball Court
    const dateRes = await request(app).get(`/api/courts?date=${testDate}`);
    assert.equal(dateRes.status, 200);
    const dateIds = dateRes.body.courts.map((c) => c.id);
    assert.ok(!dateIds.includes(padelCourtId), 'Closed court must be excluded on that date');
    assert.ok(dateIds.includes(basketballCourtId), 'Court with availability must be included');

    // 2. Combining date + sport (AND): padel on that date returns empty, basketball returns Nile Basketball Court
    const combinedPadel = await request(app).get(`/api/courts?date=${testDate}&sport=padel`);
    assert.equal(combinedPadel.status, 200);
    assert.ok(!combinedPadel.body.courts.some((c) => c.id === padelCourtId));

    const combinedBball = await request(app).get(`/api/courts?date=${testDate}&sport=basketball`);
    assert.equal(combinedBball.status, 200);
    assert.ok(combinedBball.body.courts.some((c) => c.id === basketballCourtId));

    // 3. Invalid date returns 400 INVALID_DATE
    const badRes = await request(app).get('/api/courts?date=not-a-date');
    assert.equal(badRes.status, 400);
    assert.equal(badRes.body.code, 'INVALID_DATE');
  });
});
