const fs = require('fs');
const path = require('path');
const { describe, it, before, after, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const { createApp } = require('../server/app');
const { query, closePool } = require('../server/db');
const clock = require('../server/utils/clock');
const emailService = require('../server/services/emailService');
const { cairoWallClockToDate } = require('../server/utils/cairoTime');

describe('Phase 5 - Booking, Simulated Payment, Parallel Race & Printable Receipt (FR-14 to FR-23, NFR-09)', () => {
  const app = createApp();

  // Fixed reference time: 2028-04-10 10:00:00 Africa/Cairo (08:00:00Z in winter UTC+2)
  const FIXED_NOW = new Date('2028-04-10T08:00:00.000Z');

  let padelCourtId;    // 400 EGP/hr, 08:00 - 23:00
  let footballCourtId; // 500 EGP/hr, 09:00 - 23:30
  let playerCookie;
  let ownerCookie;
  let savedBrevoKey;
  let savedSmtpHost;
  const createdBookingIds = [];

  before(async () => {
    savedBrevoKey = process.env.BREVO_API_KEY;
    savedSmtpHost = process.env.SMTP_HOST;
    delete process.env.BREVO_API_KEY;
    delete process.env.SMTP_HOST;

    const courtsRes = await query(
      `SELECT id, name FROM courts
       WHERE name IN ('Padel Court A', 'Football 5v5 Pitch') AND is_deleted = FALSE`
    );
    padelCourtId = courtsRes.rows.find((c) => c.name === 'Padel Court A').id;
    footballCourtId = courtsRes.rows.find((c) => c.name === 'Football 5v5 Pitch').id;

    // Clean any leftover test rows in our 2028-04 test window
    await query(
      `DELETE FROM payments WHERE booking_id IN (
         SELECT id FROM bookings WHERE start_at >= '2028-04-10T00:00:00Z' AND start_at < '2028-04-25T00:00:00Z'
       )`
    );
    await query(
      `DELETE FROM bookings WHERE start_at >= '2028-04-10T00:00:00Z' AND start_at < '2028-04-25T00:00:00Z'`
    );

    // Set clock to FIXED_NOW before logging in so session cookie exp matches the 2028 test window
    clock.setClock(() => FIXED_NOW);

    const playerLogin = await request(app)
      .post('/api/auth/login')
      .send({ mobile: '01000000005', password: 'Password123' });
    assert.equal(playerLogin.status, 200);
    playerCookie = playerLogin.headers['set-cookie'];

    const ownerLogin = await request(app)
      .post('/api/auth/login')
      .send({ mobile: '01000000004', password: 'Password123' });
    assert.equal(ownerLogin.status, 200);
    ownerCookie = ownerLogin.headers['set-cookie'];
  });

  beforeEach(() => {
    clock.setClock(() => FIXED_NOW);
    emailService.clearOutbox();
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
    await query(
      `DELETE FROM payments WHERE booking_id IN (
         SELECT id FROM bookings WHERE start_at >= '2028-04-10T00:00:00Z' AND start_at < '2028-04-25T00:00:00Z'
       )`
    );
    await query(
      `DELETE FROM bookings WHERE start_at >= '2028-04-10T00:00:00Z' AND start_at < '2028-04-25T00:00:00Z'`
    );
    await closePool();
  });

  it('FR-14, FR-15, BR-3, BR-4: quote endpoint computes total price, 15% deposit, and 85% remaining accurately and enforces PLAYER role', async () => {
    // Guest gets 401
    const guestRes = await request(app).get(
      `/api/bookings/quote?courtId=${padelCourtId}&date=2028-04-11&startTime=18:00&durationMinutes=60`
    );
    assert.equal(guestRes.status, 401);

    // Court Owner gets 403
    const ownerRes = await request(app)
      .get(`/api/bookings/quote?courtId=${padelCourtId}&date=2028-04-11&startTime=18:00&durationMinutes=60`)
      .set('Cookie', ownerCookie);
    assert.equal(ownerRes.status, 403);

    // 30 minutes on 400 EGP/hr court -> total 200, deposit 30, remaining 170
    const q30 = await request(app)
      .get(`/api/bookings/quote?courtId=${padelCourtId}&date=2028-04-11&startTime=18:00&durationMinutes=30`)
      .set('Cookie', playerCookie);
    assert.equal(q30.status, 200);
    assert.equal(q30.body.quote.totalPrice, 200);
    assert.equal(q30.body.quote.depositAmount, 30);
    assert.equal(q30.body.quote.remainingAmount, 170);

    // 90 minutes on 500 EGP/hr Football court -> total 750, deposit 112.50, remaining 637.50
    const q90 = await request(app)
      .post('/api/bookings/quote')
      .set('Cookie', playerCookie)
      .send({
        courtId: footballCourtId,
        date: '2028-04-11',
        startTime: '19:00',
        durationMinutes: 90
      });
    assert.equal(q90.status, 200);
    assert.equal(q90.body.quote.totalPrice, 750);
    assert.equal(q90.body.quote.depositAmount, 112.5);
    assert.equal(q90.body.quote.remainingAmount, 637.5);
  });

  it('FR-16, FR-17, BR-1, BR-2: enforces 30-minute units, 1-hour notice, 7-day horizon, and court opening/closing hours', async () => {
    // 1. Non-30-minute duration (45 min) -> 400 INVALID_DURATION
    const badDur = await request(app)
      .post('/api/bookings')
      .set('Cookie', playerCookie)
      .send({
        courtId: padelCourtId,
        date: '2028-04-11',
        startTime: '14:00',
        durationMinutes: 45,
        paymentMethod: 'CARD',
        paymentOutcome: 'SUCCESS'
      });
    assert.equal(badDur.status, 400);
    assert.equal(badDur.body.code, 'INVALID_DURATION');

    // 2. Non-30-minute boundary start time (14:15) -> 400 INVALID_SLOT_BOUNDARY
    const badStart = await request(app)
      .post('/api/bookings')
      .set('Cookie', playerCookie)
      .send({
        courtId: padelCourtId,
        date: '2028-04-11',
        startTime: '14:15',
        durationMinutes: 60,
        paymentMethod: 'CARD',
        paymentOutcome: 'SUCCESS'
      });
    assert.equal(badStart.status, 400);
    assert.equal(badStart.body.code, 'INVALID_SLOT_BOUNDARY');

    // 3. Less than 1 hour from now (FIXED_NOW is 2028-04-10 10:00 Cairo; 10:30 is only 30 mins ahead)
    const tooSoon = await request(app)
      .post('/api/bookings')
      .set('Cookie', playerCookie)
      .send({
        courtId: padelCourtId,
        date: '2028-04-10',
        startTime: '10:30',
        durationMinutes: 60,
        paymentMethod: 'CARD',
        paymentOutcome: 'SUCCESS'
      });
    assert.equal(tooSoon.status, 400);
    assert.equal(tooSoon.body.code, 'BOOKING_TOO_SOON');

    // 4. More than 7 days ahead (2028-04-18 12:00 is > 7 days from 2028-04-10 10:00)
    const tooFar = await request(app)
      .post('/api/bookings')
      .set('Cookie', playerCookie)
      .send({
        courtId: padelCourtId,
        date: '2028-04-18',
        startTime: '12:00',
        durationMinutes: 60,
        paymentMethod: 'CARD',
        paymentOutcome: 'SUCCESS'
      });
    assert.equal(tooFar.status, 400);
    assert.equal(tooFar.body.code, 'BOOKING_TOO_FAR');

    // 5. Past court closing time (Padel Court A closes at 23:00; 22:30 + 60m -> 23:30)
    const pastClose = await request(app)
      .post('/api/bookings')
      .set('Cookie', playerCookie)
      .send({
        courtId: padelCourtId,
        date: '2028-04-11',
        startTime: '22:30',
        durationMinutes: 60,
        paymentMethod: 'FAWRY',
        paymentOutcome: 'SUCCESS'
      });
    assert.equal(pastClose.status, 400);
    assert.equal(pastClose.body.code, 'PAST_CLOSING_TIME');
  });

  it('FR-18, FR-19, FR-20, BR-6: simulated payment FAILURE creates NO booking row and keeps the slot AVAILABLE', async () => {
    const failRes = await request(app)
      .post('/api/bookings')
      .set('Cookie', playerCookie)
      .send({
        courtId: padelCourtId,
        date: '2028-04-12',
        startTime: '15:00',
        durationMinutes: 60,
        paymentMethod: 'FAWRY',
        paymentOutcome: 'FAILURE'
      });

    assert.equal(failRes.status, 402);
    assert.equal(failRes.body.code, 'PAYMENT_FAILED');

    // Confirm zero booking rows exist in DB for 2028-04-12 15:00-16:00 Cairo
    const expectedStartUtc = cairoWallClockToDate('2028-04-12', 15 * 60);
    const dbCheck = await query(
      `SELECT COUNT(*)::int AS count
       FROM bookings
       WHERE court_id = $1
         AND start_at = $2`,
      [padelCourtId, expectedStartUtc]
    );
    assert.equal(dbCheck.rows[0].count, 0);

    // Confirm availability grid still marks 15:00 and 15:30 as AVAILABLE
    const avail = await request(app).get(
      `/api/courts/${padelCourtId}/availability?date=2028-04-12`
    );
    assert.equal(avail.status, 200);
    const slot1500 = avail.body.slots.find((s) => s.startTime === '15:00');
    const slot1530 = avail.body.slots.find((s) => s.startTime === '15:30');
    assert.equal(slot1500.status, 'AVAILABLE');
    assert.equal(slot1530.status, 'AVAILABLE');
  });

  it('FR-16, FR-18, FR-21, BR-5, BR-7: two parallel requests for the same slot produce exactly ONE confirmed booking and the other gets "no longer available"', async () => {
    const payloadA = {
      courtId: padelCourtId,
      date: '2028-04-13',
      startTime: '18:00',
      durationMinutes: 60,
      paymentMethod: 'INSTAPAY',
      paymentOutcome: 'SUCCESS'
    };
    const payloadB = {
      courtId: padelCourtId,
      date: '2028-04-13',
      startTime: '18:00',
      durationMinutes: 60,
      paymentMethod: 'VODAFONE_CASH',
      paymentOutcome: 'SUCCESS'
    };

    const [resA, resB] = await Promise.all([
      request(app).post('/api/bookings').set('Cookie', playerCookie).send(payloadA),
      request(app).post('/api/bookings').set('Cookie', playerCookie).send(payloadB)
    ]);

    const statuses = [resA.status, resB.status].sort((a, b) => a - b);
    assert.deepEqual(statuses, [201, 409]);

    const winner = resA.status === 201 ? resA : resB;
    const loser = resA.status === 409 ? resA : resB;
    createdBookingIds.push(winner.body.booking.id);

    assert.equal(winner.body.booking.status, 'CONFIRMED');
    assert.equal(winner.body.booking.depositStatus, 'PAID');
    assert.equal(loser.body.code, 'SLOT_UNAVAILABLE');
    assert.match(loser.body.error, /no longer available/i);

    // Confirm exactly ONE row in PostgreSQL bookings and payments for that slot
    const dbRows = await query(
      `SELECT id FROM bookings
       WHERE court_id = $1
         AND status = 'CONFIRMED'
         AND start_at = $2`,
      [padelCourtId, winner.body.booking.startAt]
    );
    assert.equal(dbRows.rows.length, 1);

    const payRows = await query(
      `SELECT id, status, amount FROM payments WHERE booking_id = $1`,
      [winner.body.booking.id]
    );
    assert.equal(payRows.rows.length, 1);
    assert.equal(payRows.rows[0].status, 'SUCCESS');
    assert.equal(Number(payRows.rows[0].amount), 60);

    // Confirm confirmation email was dispatched once
    const emails = emailService.getOutbox('player@slotify.eg');
    assert.equal(emails.length, 1);
    assert.match(emails[0].subject, new RegExp(winner.body.booking.bookingNumber));
  });

  it('FR-22, FR-23: receipt contains all 7 required fields (booking number, court, date, time, total price, deposit paid, remaining amount)', async () => {
    const createRes = await request(app)
      .post('/api/bookings')
      .set('Cookie', playerCookie)
      .send({
        courtId: footballCourtId,
        date: '2028-04-14',
        startTime: '20:00',
        durationMinutes: 90,
        paymentMethod: 'CARD',
        paymentOutcome: 'SUCCESS'
      });
    assert.equal(createRes.status, 201);
    const created = createRes.body.booking;
    createdBookingIds.push(created.id);

    const receiptRes = await request(app)
      .get(`/api/bookings/${created.bookingNumber}`)
      .set('Cookie', playerCookie);
    assert.equal(receiptRes.status, 200);

    const r = receiptRes.body.booking;
    assert.match(r.bookingNumber, /^SLT-/);
    assert.equal(r.courtName, 'Football 5v5 Pitch');
    assert.equal(r.date, '2028-04-14');
    assert.equal(r.startTime, '20:00');
    assert.equal(r.endTime, '21:30');
    assert.equal(r.totalPrice, 750);
    assert.equal(r.depositAmount, 112.5);
    assert.equal(r.depositStatus, 'PAID');
    assert.equal(r.remainingAmount, 637.5);
    assert.equal(r.paymentMethod, 'CARD');
  });

  it('NFR-09: player finishes booking in <= 5 UI steps from court page and receipt page is printable', async () => {
    const publicDir = path.join(__dirname, '..', 'public');
    const courtJs = fs.readFileSync(path.join(publicDir, 'js', 'court.js'), 'utf8');
    const bookingJs = fs.readFileSync(path.join(publicDir, 'js', 'booking.js'), 'utf8');
    const paymentHtml = fs.readFileSync(path.join(publicDir, 'payment.html'), 'utf8');
    const paymentJs = fs.readFileSync(path.join(publicDir, 'js', 'payment.js'), 'utf8');
    const receiptHtml = fs.readFileSync(path.join(publicDir, 'receipt.html'), 'utf8');
    const stylesCss = fs.readFileSync(path.join(publicDir, 'css', 'styles.css'), 'utf8');

    // Step 1-2: Court Details slot click -> links directly to /booking.html
    assert.match(courtJs, /\/booking\.html\?courtId=/);
    // Step 3: Booking quote page -> links directly to /payment.html
    assert.match(bookingJs, /\/payment\.html\?/);
    // Step 4: Payment page offers all 4 methods + SUCCESS/FAILURE and redirects directly to /receipt.html (4 steps total <= 5)
    for (const method of ['CARD', 'VODAFONE_CASH', 'INSTAPAY', 'FAWRY']) {
      assert.match(paymentHtml, new RegExp(`value="${method}"`));
    }
    assert.match(paymentHtml, /value="SUCCESS"/);
    assert.match(paymentHtml, /value="FAILURE"/);
    assert.match(paymentJs, /\/receipt\.html\?id=/);

    // Receipt page contains all 7 required display elements + print button + @media print stylesheet
    for (const id of [
      'rec-number',
      'rec-court',
      'rec-date',
      'rec-time',
      'rec-total',
      'rec-deposit',
      'rec-remaining',
      'print-receipt-btn'
    ]) {
      assert.match(receiptHtml, new RegExp(`id="${id}"`));
    }
    assert.match(stylesCss, /@media print/);
  });
});
