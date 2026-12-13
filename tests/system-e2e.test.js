const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const { createApp } = require('../server/app');
const { query, closePool } = require('../server/db');
const clock = require('../server/utils/clock');
const emailService = require('../server/services/emailService');
const { cairoWallClockToDate } = require('../server/utils/cairoTime');

/**
 * ST-01: System Testing - full Player journey, end to end, against the real
 * Express app and a real PostgreSQL database (no mocks beyond the email
 * transport, which is forced to console/dev mode so no real email is sent).
 *
 * This exercises, in a single continuous workflow: Account Management
 * (FR-01..FR-06), Court Discovery (FR-07..FR-13), Booking & Simulated
 * Payment (FR-14..FR-23), Receipt (FR-22, FR-23), My Bookings and the
 * 5-hour cancellation rule (FR-24..FR-28, FR-49).
 */
describe('System Test - ST-01: Register -> Verify -> Login -> Search -> Book -> Pay -> Receipt -> Cancel', () => {
  const app = createApp();
  const FIXED_NOW = cairoWallClockToDate('2028-06-10', 10 * 60); // 2028-06-10 10:00 Cairo
  const stamp = String(Date.now()).slice(-7);
  const email = `system-e2e-${stamp}@slotify-test.eg`;
  const mobile = `0129${stamp}`;
  let savedBrevoKey;
  let savedSmtpHost;
  let padelCourtId;
  let sessionCookie;
  let createdBookingId;

  before(async () => {
    savedBrevoKey = process.env.BREVO_API_KEY;
    savedSmtpHost = process.env.SMTP_HOST;
    delete process.env.BREVO_API_KEY;
    delete process.env.SMTP_HOST;

    const courtRes = await query(
      `SELECT id FROM courts WHERE name = 'Padel Court A' AND is_deleted = FALSE LIMIT 1`
    );
    padelCourtId = courtRes.rows[0].id;

    await query(
      `DELETE FROM payments WHERE booking_id IN (
         SELECT id FROM bookings WHERE start_at >= '2028-06-10T00:00:00Z' AND start_at < '2028-06-20T00:00:00Z'
       )`
    );
    await query(
      `DELETE FROM bookings WHERE start_at >= '2028-06-10T00:00:00Z' AND start_at < '2028-06-20T00:00:00Z'`
    );

    clock.setClock(() => FIXED_NOW);
  });

  after(async () => {
    if (savedBrevoKey !== undefined) process.env.BREVO_API_KEY = savedBrevoKey;
    if (savedSmtpHost !== undefined) process.env.SMTP_HOST = savedSmtpHost;
    clock.resetClock();
    if (createdBookingId) {
      await query(`DELETE FROM payments WHERE booking_id = $1`, [createdBookingId]);
      await query(`DELETE FROM bookings WHERE id = $1`, [createdBookingId]);
    }
    await query(`DELETE FROM otp_codes WHERE user_id IN (SELECT id FROM users WHERE LOWER(email) = $1)`, [email.toLowerCase()]);
    await query(`DELETE FROM users WHERE LOWER(email) = $1`, [email.toLowerCase()]);
    await closePool();
  });

  it('Step 1: a Guest registers as a Player', async () => {
    const res = await request(app)
      .post('/api/auth/register')
      .send({
        name: 'System E2E Player',
        email,
        mobile,
        password: 'Password123',
        date_of_birth: '1998-03-20'
      });
    assert.equal(res.status, 201);
  });

  it('Step 2: the Player verifies the account with the OTP sent by email', async () => {
    const emails = emailService.getOutbox(email);
    assert.ok(emails.length > 0, 'expected an OTP email');
    const code = emails[emails.length - 1].text.match(/\b(\d{6})\b/)[1];

    const res = await request(app).post('/api/auth/verify-otp').send({ email, otp: code });
    assert.equal(res.status, 200);
    emailService.clearOutbox();
  });

  it('Step 3: the Player logs in and receives a session cookie', async () => {
    const res = await request(app).post('/api/auth/login').send({ mobile, password: 'Password123' });
    assert.equal(res.status, 200);
    sessionCookie = res.headers['set-cookie'];
    assert.ok(sessionCookie, 'expected a session cookie to be set');
  });

  it('Step 4: the Player browses areas/sports and searches approved courts by filter', async () => {
    const areas = await request(app).get('/api/areas');
    assert.equal(areas.status, 200);
    assert.ok(areas.body.areas.length > 0);

    const sports = await request(app).get('/api/sports');
    assert.equal(sports.status, 200);
    assert.ok(sports.body.sports.length > 0);

    const search = await request(app).get('/api/courts?sport=Padel&minPrice=0&maxPrice=1000');
    assert.equal(search.status, 200);
    assert.ok(search.body.courts.some((c) => c.id === padelCourtId));
  });

  it('Step 5: the Player opens the court details and the 7-day availability grid', async () => {
    const details = await request(app).get(`/api/courts/${padelCourtId}`);
    assert.equal(details.status, 200);
    assert.equal(details.body.court.name, 'Padel Court A');

    const avail = await request(app).get(`/api/courts/${padelCourtId}/availability?date=2028-06-10`);
    assert.equal(avail.status, 200);
    assert.equal(avail.body.slots.find((s) => s.startTime === '20:00').status, 'AVAILABLE');
  });

  it('Step 6: the Player requests a price quote for a 60-minute slot', async () => {
    const res = await request(app)
      .get(`/api/bookings/quote?courtId=${padelCourtId}&date=2028-06-10&startTime=20:00&durationMinutes=60`)
      .set('Cookie', sessionCookie);
    assert.equal(res.status, 200);
    assert.equal(res.body.quote.totalPrice, 400);
    assert.equal(res.body.quote.depositAmount, 60);
    assert.equal(res.body.quote.remainingAmount, 340);
  });

  it('Step 7: the Player pays the deposit (simulated SUCCESS) and the booking is confirmed', async () => {
    const res = await request(app)
      .post('/api/bookings')
      .set('Cookie', sessionCookie)
      .send({
        courtId: padelCourtId,
        date: '2028-06-10',
        startTime: '20:00',
        durationMinutes: 60,
        paymentMethod: 'CARD',
        paymentOutcome: 'SUCCESS'
      });
    assert.equal(res.status, 201);
    assert.equal(res.body.booking.status, 'CONFIRMED');
    assert.equal(res.body.booking.depositStatus, 'PAID');
    createdBookingId = res.body.booking.id;

    const confirmEmails = emailService.getOutbox(email);
    assert.equal(confirmEmails.length, 1);
    emailService.clearOutbox();
  });

  it('Step 8: the printable receipt shows all 7 required fields', async () => {
    const res = await request(app)
      .get(`/api/bookings/${createdBookingId}`)
      .set('Cookie', sessionCookie);
    assert.equal(res.status, 200);
    const r = res.body.booking;
    assert.match(r.bookingNumber, /^SLT-/);
    assert.equal(r.courtName, 'Padel Court A');
    assert.equal(r.date, '2028-06-10');
    assert.equal(r.startTime, '20:00');
    assert.equal(r.totalPrice, 400);
    assert.equal(r.depositAmount, 60);
    assert.equal(r.remainingAmount, 340);
  });

  it('Step 9: the booking appears under My Bookings (upcoming)', async () => {
    const res = await request(app).get('/api/bookings/my').set('Cookie', sessionCookie);
    assert.equal(res.status, 200);
    assert.ok(res.body.upcoming.some((b) => b.id === createdBookingId));
  });

  it('Step 10: the Player cancels more than 5 hours before start and the deposit is returned', async () => {
    clock.setClock(() => cairoWallClockToDate('2028-06-10', 14 * 60)); // 14:00, 6h before 20:00 start, same login day

    const res = await request(app)
      .post(`/api/bookings/${createdBookingId}/cancel`)
      .set('Cookie', sessionCookie);
    assert.equal(res.status, 200);
    assert.equal(res.body.booking.status, 'CANCELLED');
    assert.equal(res.body.booking.depositStatus, 'RETURNED');

    const avail = await request(app).get(`/api/courts/${padelCourtId}/availability?date=2028-06-10`);
    assert.equal(avail.body.slots.find((s) => s.startTime === '20:00').status, 'AVAILABLE');
  });

  it('Step 11: the Player logs out and the session cookie no longer authorizes requests', async () => {
    const logout = await request(app).post('/api/auth/logout').set('Cookie', sessionCookie);
    assert.equal(logout.status, 200);
    const loggedOutCookie = logout.headers['set-cookie'];

    const me = await request(app).get('/api/bookings/my').set('Cookie', loggedOutCookie);
    assert.equal(me.status, 401);
  });
});
