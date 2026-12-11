const bcrypt = require('bcrypt');
const { describe, it, before, after, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const { createApp } = require('../server/app');
const { query, closePool } = require('../server/db');
const clock = require('../server/utils/clock');
const emailService = require('../server/services/emailService');
const { cairoWallClockToDate } = require('../server/utils/cairoTime');

describe('Phase 6 - My Bookings, 5-Hour Cancellation Rule & Completion (FR-24 to FR-28, FR-49)', () => {
  const app = createApp();

  let padelCourtId;
  let testPlayerId;
  let testPlayerEmail;
  let testPlayerMobile;
  let otherPlayerCookie;
  let savedBrevoKey;
  let savedSmtpHost;
  const createdBookingIds = [];

  /**
   * Helper to set the injectable clock to an exact Africa/Cairo wall-clock date and HH:MM.
   */
  function setCairoClock(dateStr, hhmm) {
    const [hh, mm] = hhmm.split(':').map(Number);
    const instant = cairoWallClockToDate(dateStr, hh * 60 + mm);
    clock.setClock(() => instant);
    return instant;
  }

  /**
   * Log in the dedicated test player at the active injected clock time.
   */
  async function loginTestPlayer() {
    const res = await request(app)
      .post('/api/auth/login')
      .send({ mobile: testPlayerMobile, password: 'Password123' });
    assert.equal(res.status, 200);
    return res.headers['set-cookie'];
  }

  before(async () => {
    savedBrevoKey = process.env.BREVO_API_KEY;
    savedSmtpHost = process.env.SMTP_HOST;
    delete process.env.BREVO_API_KEY;
    delete process.env.SMTP_HOST;

    const courtRes = await query(
      `SELECT id FROM courts WHERE name = 'Padel Court A' AND is_deleted = FALSE LIMIT 1`
    );
    padelCourtId = courtRes.rows[0].id;

    // Clean any leftover bookings in the 2028-05 test range
    await query(
      `DELETE FROM payments WHERE booking_id IN (
         SELECT id FROM bookings WHERE start_at >= '2028-05-10T00:00:00Z' AND start_at < '2028-05-25T00:00:00Z'
       )`
    );
    await query(
      `DELETE FROM bookings WHERE start_at >= '2028-05-10T00:00:00Z' AND start_at < '2028-05-25T00:00:00Z'`
    );

    const stamp = String(Date.now()).slice(-7);
    testPlayerEmail = `phase6-player-${stamp}@slotify-test.eg`;
    testPlayerMobile = `0128${stamp}`; // 11-digit Egyptian mobile (012...)
    const hash = await bcrypt.hash('Password123', 10);

    const userRes = await query(
      `INSERT INTO users (name, email, mobile, password_hash, date_of_birth, role, is_verified, is_active, is_deleted)
       VALUES ('Phase6 Test Player', $1, $2, $3, '1999-06-01', 'PLAYER', TRUE, TRUE, FALSE)
       RETURNING id`,
      [testPlayerEmail, testPlayerMobile, hash]
    );
    testPlayerId = userRes.rows[0].id;
  });

  afterEach(() => {
    clock.resetClock();
    emailService.clearOutbox();
  });

  after(async () => {
    if (savedBrevoKey !== undefined) process.env.BREVO_API_KEY = savedBrevoKey;
    if (savedSmtpHost !== undefined) process.env.SMTP_HOST = savedSmtpHost;
    clock.resetClock();
    if (createdBookingIds.length > 0) {
      await query(`DELETE FROM payments WHERE booking_id = ANY($1::int[])`, [createdBookingIds]);
      await query(`DELETE FROM bookings WHERE id = ANY($1::int[])`, [createdBookingIds]);
    }
    if (testPlayerId) {
      await query(`DELETE FROM payments WHERE booking_id IN (SELECT id FROM bookings WHERE player_id = $1)`, [testPlayerId]);
      await query(`DELETE FROM bookings WHERE player_id = $1`, [testPlayerId]);
      await query(`DELETE FROM users WHERE id = $1`, [testPlayerId]);
    }
    await closePool();
  });

  it('FR-25, FR-26, FR-28, FR-49: cancel at 6 hours before start returns the deposit, sends cancellation email, and releases the slot', async () => {
    // 10:00 Cairo on 2028-05-15 -> book 18:00 - 19:00
    setCairoClock('2028-05-15', '10:00');
    const cookie = await loginTestPlayer();

    const createRes = await request(app)
      .post('/api/bookings')
      .set('Cookie', cookie)
      .send({
        courtId: padelCourtId,
        date: '2028-05-15',
        startTime: '18:00',
        durationMinutes: 60,
        paymentMethod: 'CARD',
        paymentOutcome: 'SUCCESS'
      });
    assert.equal(createRes.status, 201);
    const firstBooking = createRes.body.booking;
    createdBookingIds.push(firstBooking.id);
    emailService.clearOutbox();

    // Advance injectable clock to 12:00 Cairo (exactly 6 hours before 18:00 start)
    setCairoClock('2028-05-15', '12:00');

    const cancelRes = await request(app)
      .post(`/api/bookings/${firstBooking.id}/cancel`)
      .set('Cookie', cookie);
    assert.equal(cancelRes.status, 200);
    assert.equal(cancelRes.body.booking.status, 'CANCELLED');
    assert.equal(cancelRes.body.booking.depositStatus, 'RETURNED');

    // Verify cancellation email was sent with RETURNED outcome
    const emails = emailService.getOutbox(testPlayerEmail);
    assert.equal(emails.length, 1);
    assert.match(emails[0].subject, /Cancelled/i);
    assert.match(emails[0].text, /RETURNED/);

    // Verify availability grid shows 18:00 and 18:30 released back to AVAILABLE
    const availRes = await request(app).get(
      `/api/courts/${padelCourtId}/availability?date=2028-05-15`
    );
    assert.equal(availRes.status, 200);
    assert.equal(availRes.body.slots.find((s) => s.startTime === '18:00').status, 'AVAILABLE');
    assert.equal(availRes.body.slots.find((s) => s.startTime === '18:30').status, 'AVAILABLE');

    // Verify another booking can now be confirmed in that exact released slot
    const rebookRes = await request(app)
      .post('/api/bookings')
      .set('Cookie', cookie)
      .send({
        courtId: padelCourtId,
        date: '2028-05-15',
        startTime: '18:00',
        durationMinutes: 60,
        paymentMethod: 'INSTAPAY',
        paymentOutcome: 'SUCCESS'
      });
    assert.equal(rebookRes.status, 201);
    createdBookingIds.push(rebookRes.body.booking.id);
  });

  it('FR-25, FR-27, FR-49: cancel at 4 hours before start forfeits the deposit and sends cancellation email', async () => {
    // 10:00 Cairo on 2028-05-16 -> book 18:00 - 19:00
    setCairoClock('2028-05-16', '10:00');
    const cookie = await loginTestPlayer();

    const createRes = await request(app)
      .post('/api/bookings')
      .set('Cookie', cookie)
      .send({
        courtId: padelCourtId,
        date: '2028-05-16',
        startTime: '18:00',
        durationMinutes: 60,
        paymentMethod: 'VODAFONE_CASH',
        paymentOutcome: 'SUCCESS'
      });
    assert.equal(createRes.status, 201);
    const booking = createRes.body.booking;
    createdBookingIds.push(booking.id);
    emailService.clearOutbox();

    // Advance injectable clock to 14:00 Cairo (4 hours before 18:00 start -> < 5 hours)
    setCairoClock('2028-05-16', '14:00');

    const cancelRes = await request(app)
      .post(`/api/bookings/${booking.id}/cancel`)
      .set('Cookie', cookie);
    assert.equal(cancelRes.status, 200);
    assert.equal(cancelRes.body.booking.status, 'CANCELLED');
    assert.equal(cancelRes.body.booking.depositStatus, 'FORFEITED');

    const emails = emailService.getOutbox(testPlayerEmail);
    assert.equal(emails.length, 1);
    assert.match(emails[0].text, /FORFEITED/);
  });

  it('FR-24, FR-25: cancellation after start is refused, finished booking becomes COMPLETED, and My Bookings separates upcoming vs past', async () => {
    // 10:00 Cairo on 2028-05-17 -> book match A (16:00 - 17:00 today) and match B (19:00 - 20:00 tomorrow)
    setCairoClock('2028-05-17', '10:00');
    const cookie = await loginTestPlayer();

    const otherLogin = await request(app)
      .post('/api/auth/login')
      .send({ mobile: '01000000005', password: 'Password123' });
    otherPlayerCookie = otherLogin.headers['set-cookie'];

    const resA = await request(app)
      .post('/api/bookings')
      .set('Cookie', cookie)
      .send({
        courtId: padelCourtId,
        date: '2028-05-17',
        startTime: '16:00',
        durationMinutes: 60,
        paymentMethod: 'CARD',
        paymentOutcome: 'SUCCESS'
      });
    assert.equal(resA.status, 201);
    const matchA = resA.body.booking;
    createdBookingIds.push(matchA.id);

    const resB = await request(app)
      .post('/api/bookings')
      .set('Cookie', cookie)
      .send({
        courtId: padelCourtId,
        date: '2028-05-18',
        startTime: '19:00',
        durationMinutes: 60,
        paymentMethod: 'FAWRY',
        paymentOutcome: 'SUCCESS'
      });
    assert.equal(resB.status, 201);
    const matchB = resB.body.booking;
    createdBookingIds.push(matchB.id);

    // Different player cannot cancel matchA -> 403 FORBIDDEN
    const forbiddenCancel = await request(app)
      .post(`/api/bookings/${matchA.id}/cancel`)
      .set('Cookie', otherPlayerCookie);
    assert.equal(forbiddenCancel.status, 403);

    // Advance clock to 16:15 Cairo (15 minutes AFTER matchA's 16:00 start) -> cancellation refused
    setCairoClock('2028-05-17', '16:15');
    const lateCancel = await request(app)
      .post(`/api/bookings/${matchA.id}/cancel`)
      .set('Cookie', cookie);
    assert.equal(lateCancel.status, 400);
    assert.equal(lateCancel.body.code, 'CANCELLATION_PAST_START');

    // Advance clock to 17:05 Cairo (5 minutes AFTER matchA's 17:00 end time)
    setCairoClock('2028-05-17', '17:05');

    const listRes = await request(app)
      .get('/api/bookings')
      .set('Cookie', cookie);
    assert.equal(listRes.status, 200);

    // matchB (2028-05-18 19:00) is still upcoming CONFIRMED
    const upcomingIds = listRes.body.upcoming.map((b) => b.id);
    assert.ok(upcomingIds.includes(matchB.id));
    assert.ok(!upcomingIds.includes(matchA.id));

    // matchA (2028-05-17 16:00-17:00) has automatically transitioned to COMPLETED in past history
    const completedMatchA = listRes.body.past.find((b) => b.id === matchA.id);
    assert.ok(completedMatchA, 'Expected finished booking in past list');
    assert.equal(completedMatchA.status, 'COMPLETED');

    // Earlier cancelled bookings also appear in past history
    assert.ok(listRes.body.past.some((b) => b.status === 'CANCELLED'));
  });
});
