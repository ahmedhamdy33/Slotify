const { describe, it, before, after, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const cookieParser = require('cookie-parser');
const request = require('supertest');
const { createApp } = require('../server/app');
const { query, closePool } = require('../server/db');
const clock = require('../server/utils/clock');
const emailService = require('../server/services/emailService');
const { attachUser, requireRole, requireAdminType } = require('../server/middleware/auth');

describe('Phase 2 - Accounts & Authentication (FR-01 to FR-06)', () => {
  const app = createApp();
  const createdEmails = [];
  const baseStamp = String(Date.now()).slice(-7);
  let savedBrevoKey;
  let savedSmtpHost;

  before(() => {
    savedBrevoKey = process.env.BREVO_API_KEY;
    savedSmtpHost = process.env.SMTP_HOST;
    delete process.env.BREVO_API_KEY;
    delete process.env.SMTP_HOST;
  });

  function uniqueMobile(index) {
    return `011${String(index)}${baseStamp}`; // 3 + 1 + 7 = 11 digits
  }

  function uniqueEmail(label) {
    const email = `phase2-${label}-${baseStamp}@slotify-test.eg`;
    createdEmails.push(email);
    return email;
  }

  function extractOtpFromEmail(email) {
    const emails = emailService.getOutbox(email);
    assert.ok(emails.length > 0, `Expected an OTP email sent to ${email}`);
    const latest = emails[emails.length - 1];
    const match = latest.text.match(/\b(\d{6})\b/);
    assert.ok(match, 'Expected 6-digit OTP code in email body');
    return match[1];
  }

  afterEach(() => {
    clock.resetClock();
    emailService.clearOutbox();
  });

  after(async () => {
    if (savedBrevoKey !== undefined) process.env.BREVO_API_KEY = savedBrevoKey;
    if (savedSmtpHost !== undefined) process.env.SMTP_HOST = savedSmtpHost;
    clock.resetClock();
    if (createdEmails.length > 0) {
      await query(
        `DELETE FROM otp_codes
         WHERE user_id IN (SELECT id FROM users WHERE LOWER(email) = ANY($1::text[]))`,
        [createdEmails.map((e) => e.toLowerCase())]
      );
      await query(
        `DELETE FROM users WHERE LOWER(email) = ANY($1::text[])`,
        [createdEmails.map((e) => e.toLowerCase())]
      );
    }
    await closePool();
  });

  it('FR-01: rejects weak password, duplicate email, duplicate mobile, and stores hashed password & OTP', async () => {
    const email = uniqueEmail('reg1');
    const mobile = uniqueMobile(1);

    // Weak password (only letters, too short)
    const weakShort = await request(app)
      .post('/api/auth/register')
      .send({
        name: 'Test Player',
        email,
        mobile,
        password: 'abc1',
        date_of_birth: '2000-01-15'
      });
    assert.equal(weakShort.status, 400);
    assert.equal(weakShort.body.code, 'WEAK_PASSWORD');

    // Weak password (8+ chars, no digits)
    const weakNoDigits = await request(app)
      .post('/api/auth/register')
      .send({
        name: 'Test Player',
        email,
        mobile,
        password: 'PasswordOnly',
        date_of_birth: '2000-01-15'
      });
    assert.equal(weakNoDigits.status, 400);
    assert.equal(weakNoDigits.body.code, 'WEAK_PASSWORD');

    // Valid registration
    const validRes = await request(app)
      .post('/api/auth/register')
      .send({
        name: 'Ali Mohamed',
        email,
        mobile,
        password: 'Password123',
        date_of_birth: '2000-01-15'
      });
    assert.equal(validRes.status, 201);
    assert.equal(validRes.body.user.isVerified, false);
    assert.equal(validRes.body.user.isActive, false);
    assert.equal(validRes.body.user.role, 'PLAYER');
    assert.equal(validRes.body.user.passwordHash, undefined);

    // Verify OTP was emailed and stored hashed in otp_codes
    const otp = extractOtpFromEmail(email);
    const otpDb = await query(
      `SELECT code_hash FROM otp_codes WHERE user_id = $1 ORDER BY id DESC LIMIT 1`,
      [validRes.body.user.id]
    );
    assert.equal(otpDb.rows.length, 1);
    assert.notEqual(otpDb.rows[0].code_hash, otp);
    assert.match(otpDb.rows[0].code_hash, /^\$2[aby]\$/);

    // Duplicate email rejected
    const dupEmailRes = await request(app)
      .post('/api/auth/register')
      .send({
        name: 'Another User',
        email: email.toUpperCase(),
        mobile: uniqueMobile(2),
        password: 'Password123',
        date_of_birth: '1999-03-10'
      });
    assert.equal(dupEmailRes.status, 409);
    assert.equal(dupEmailRes.body.code, 'EMAIL_EXISTS');

    // Duplicate mobile rejected
    const dupMobileRes = await request(app)
      .post('/api/auth/register')
      .send({
        name: 'Another User',
        email: uniqueEmail('reg2'),
        mobile,
        password: 'Password123',
        date_of_birth: '1999-03-10'
      });
    assert.equal(dupMobileRes.status, 409);
    assert.equal(dupMobileRes.body.code, 'MOBILE_EXISTS');
  });

  it('FR-02: wrong OTP fails, then correct OTP activates the account', async () => {
    const email = uniqueEmail('otp-ok');
    const mobile = uniqueMobile(3);

    const regRes = await request(app)
      .post('/api/auth/register')
      .send({
        name: 'Sara Ahmed',
        email,
        mobile,
        password: 'Password123',
        date_of_birth: '2001-07-20'
      });
    assert.equal(regRes.status, 201);

    const realOtp = extractOtpFromEmail(email);
    const wrongOtp = realOtp === '000000' ? '999999' : '000000';

    const wrongRes = await request(app)
      .post('/api/auth/verify-otp')
      .send({ email, otp: wrongOtp });
    assert.equal(wrongRes.status, 400);
    assert.equal(wrongRes.body.code, 'OTP_INVALID');

    const okRes = await request(app)
      .post('/api/auth/verify-otp')
      .send({ email, otp: realOtp });
    assert.equal(okRes.status, 200);
    assert.equal(okRes.body.verified, true);
    assert.equal(okRes.body.user.isVerified, true);
    assert.equal(okRes.body.user.isActive, true);
  });

  it('FR-02: expired OTP (after 5 minutes) is rejected', async () => {
    const baseTime = new Date('2027-01-15T12:00:00Z');
    clock.setClock(() => baseTime);

    const email = uniqueEmail('otp-exp');
    const mobile = uniqueMobile(4);

    const regRes = await request(app)
      .post('/api/auth/register')
      .send({
        name: 'Tarek Adel',
        email,
        mobile,
        password: 'Password123',
        date_of_birth: '1997-11-05'
      });
    assert.equal(regRes.status, 201);

    const otp = extractOtpFromEmail(email);

    // Advance clock by 6 minutes (past 5-minute TTL)
    clock.setClock(() => new Date(baseTime.getTime() + 6 * 60 * 1000));

    const expiredRes = await request(app)
      .post('/api/auth/verify-otp')
      .send({ email, otp });
    assert.equal(expiredRes.status, 400);
    assert.equal(expiredRes.body.code, 'OTP_EXPIRED');

    // Resend OTP issues a new code valid from the current clock
    const resendRes = await request(app)
      .post('/api/auth/resend-otp')
      .send({ email });
    assert.equal(resendRes.status, 200);
    const freshOtp = extractOtpFromEmail(email);

    const verifyFreshRes = await request(app)
      .post('/api/auth/verify-otp')
      .send({ email, otp: freshOtp });
    assert.equal(verifyFreshRes.status, 200);
    assert.equal(verifyFreshRes.body.verified, true);
  });

  it('FR-03 & FR-04: inactive account cannot log in; login succeeds when active, sets httpOnly lax cookie, and logout clears it', async () => {
    const email = uniqueEmail('login');
    const mobile = uniqueMobile(5);

    await request(app)
      .post('/api/auth/register')
      .send({
        name: 'Youssef Nabil',
        email,
        mobile,
        password: 'Password123',
        date_of_birth: '1996-04-12'
      });

    // Inactive account cannot log in
    const inactiveRes = await request(app)
      .post('/api/auth/login')
      .send({ mobile, password: 'Password123' });
    assert.equal(inactiveRes.status, 403);
    assert.equal(inactiveRes.body.code, 'ACCOUNT_INACTIVE');

    // Verify OTP to activate account
    const otp = extractOtpFromEmail(email);
    const verifyRes = await request(app)
      .post('/api/auth/verify-otp')
      .send({ email, otp });
    assert.equal(verifyRes.status, 200);

    // Wrong password fails
    const badPassRes = await request(app)
      .post('/api/auth/login')
      .send({ mobile, password: 'WrongPassword9' });
    assert.equal(badPassRes.status, 401);
    assert.equal(badPassRes.body.code, 'INVALID_CREDENTIALS');

    // Correct credentials succeed using cookie agent
    const agent = request.agent(app);
    const loginRes = await agent
      .post('/api/auth/login')
      .send({ mobile, password: 'Password123' });
    assert.equal(loginRes.status, 200);
    assert.equal(loginRes.body.user.mobile, mobile);

    const setCookieHeader = loginRes.headers['set-cookie']?.join('; ') || '';
    assert.match(setCookieHeader, /slotify_session=/);
    assert.match(setCookieHeader, /HttpOnly/i);
    assert.match(setCookieHeader, /SameSite=Lax/i);

    const meRes = await agent.get('/api/auth/me');
    assert.equal(meRes.status, 200);
    assert.equal(meRes.body.user.mobile, mobile);

    // Logout clears session
    const logoutRes = await agent.post('/api/auth/logout');
    assert.equal(logoutRes.status, 200);

    const afterLogoutProfile = await agent.get('/api/profile');
    assert.equal(afterLogoutProfile.status, 401);
  });

  it('FR-05: profile view and update works for name, email, and photo', async () => {
    const email = uniqueEmail('profile');
    const updatedEmail = uniqueEmail('profile-new');
    const mobile = uniqueMobile(6);

    await request(app)
      .post('/api/auth/register')
      .send({
        name: 'Nourhan Samir',
        email,
        mobile,
        password: 'Password123',
        date_of_birth: '1999-09-09'
      });

    const otp = extractOtpFromEmail(email);
    await request(app).post('/api/auth/verify-otp').send({ email, otp });

    const agent = request.agent(app);
    await agent.post('/api/auth/login').send({ mobile, password: 'Password123' });

    const viewRes = await agent.get('/api/profile');
    assert.equal(viewRes.status, 200);
    assert.equal(viewRes.body.user.name, 'Nourhan Samir');

    const updateRes = await agent
      .patch('/api/profile')
      .send({
        name: 'Nourhan Samir Updated',
        email: updatedEmail,
        photo: 'https://example.com/avatar.png'
      });
    assert.equal(updateRes.status, 200);
    assert.equal(updateRes.body.user.name, 'Nourhan Samir Updated');
    assert.equal(updateRes.body.user.email, updatedEmail);
    assert.equal(updateRes.body.user.photo, 'https://example.com/avatar.png');

    // Confirm persistence on fresh GET
    const refreshed = await agent.get('/api/profile');
    assert.equal(refreshed.status, 200);
    assert.equal(refreshed.body.user.name, 'Nourhan Samir Updated');
    assert.equal(refreshed.body.user.email, updatedEmail);

    // Updating email to an existing user's email is rejected with 409
    const dupEmailUpdate = await agent
      .patch('/api/profile')
      .send({ email: 'player@slotify.eg' });
    assert.equal(dupEmailUpdate.status, 409);
    assert.equal(dupEmailUpdate.body.code, 'EMAIL_EXISTS');
  });

  it('FR-06: requireRole and requireAdminType return 403 for the wrong role and 200 for the right role', async () => {
    // Mount an isolated test router exercising the exact production middleware
    const testApp = express();
    testApp.use(cookieParser());
    testApp.use(attachUser);
    testApp.post('/login', async (req, res, next) => app(req, res, next));
    testApp.get('/owner-only', requireRole('OWNER'), (_req, res) => res.json({ ok: true }));
    testApp.get(
      '/super-admin-only',
      requireAdminType('SUPER_ADMIN'),
      (_req, res) => res.json({ ok: true })
    );

    // Unauthenticated guest -> 401
    const guestRes = await request(testApp).get('/owner-only');
    assert.equal(guestRes.status, 401);

    // Log in as seeded Player (01000000005 / Password123) via main app cookie
    const playerLogin = await request(app)
      .post('/api/auth/login')
      .send({ mobile: '01000000005', password: 'Password123' });
    assert.equal(playerLogin.status, 200);
    const playerCookie = playerLogin.headers['set-cookie'];

    const playerForbidden = await request(testApp)
      .get('/owner-only')
      .set('Cookie', playerCookie);
    assert.equal(playerForbidden.status, 403);
    assert.equal(playerForbidden.body.code, 'FORBIDDEN');

    // Log in as seeded Owner (01000000004 / Password123)
    const ownerLogin = await request(app)
      .post('/api/auth/login')
      .send({ mobile: '01000000004', password: 'Password123' });
    assert.equal(ownerLogin.status, 200);
    const ownerCookie = ownerLogin.headers['set-cookie'];

    const ownerAllowed = await request(testApp)
      .get('/owner-only')
      .set('Cookie', ownerCookie);
    assert.equal(ownerAllowed.status, 200);
    assert.equal(ownerAllowed.body.ok, true);

    // Moderator cannot access SUPER_ADMIN route -> 403
    const modLogin = await request(app)
      .post('/api/auth/login')
      .send({ mobile: '01000000003', password: 'Password123' });
    assert.equal(modLogin.status, 200);
    const modForbidden = await request(testApp)
      .get('/super-admin-only')
      .set('Cookie', modLogin.headers['set-cookie']);
    assert.equal(modForbidden.status, 403);

    // Super Admin can access SUPER_ADMIN route -> 200
    const superLogin = await request(app)
      .post('/api/auth/login')
      .send({ mobile: '01000000001', password: 'Password123' });
    assert.equal(superLogin.status, 200);
    const superAllowed = await request(testApp)
      .get('/super-admin-only')
      .set('Cookie', superLogin.headers['set-cookie']);
    assert.equal(superAllowed.status, 200);
    assert.equal(superAllowed.body.ok, true);
  });
});
