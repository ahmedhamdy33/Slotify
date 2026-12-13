const { describe, it, before, after, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const { createApp } = require('../server/app');
const { query, closePool } = require('../server/db');
const emailService = require('../server/services/emailService');

describe('Phase 8 - Minimal Admin Dashboard & 403 Role Isolation (FR-41, FR-44, FR-46)', () => {
  const app = createApp();

  let superAdminCookie;
  let supportAdminCookie;
  let moderatorCookie;
  let ownerCookie;
  let playerCookie;
  let venueId;
  let padelSportId;
  let savedBrevoKey;
  let savedSmtpHost;

  const createdCourtIds = [];

  async function loginDemo(mobile) {
    const res = await request(app)
      .post('/api/auth/login')
      .send({ mobile, password: 'Password123' });
    assert.equal(res.status, 200);
    return res.headers['set-cookie'];
  }

  before(async () => {
    savedBrevoKey = process.env.BREVO_API_KEY;
    savedSmtpHost = process.env.SMTP_HOST;
    delete process.env.BREVO_API_KEY;
    delete process.env.SMTP_HOST;

    superAdminCookie = await loginDemo('01000000001');
    supportAdminCookie = await loginDemo('01000000002');
    moderatorCookie = await loginDemo('01000000003');
    ownerCookie = await loginDemo('01000000004');
    playerCookie = await loginDemo('01000000005');

    const vRes = await query(`SELECT id FROM venues WHERE name = 'Cairo Sports Hub' AND is_deleted = FALSE LIMIT 1`);
    venueId = vRes.rows[0].id;

    const sRes = await query(`SELECT id FROM sports WHERE slug = 'padel' LIMIT 1`);
    padelSportId = sRes.rows[0].id;
  });

  afterEach(() => {
    emailService.clearOutbox();
  });

  after(async () => {
    if (savedBrevoKey !== undefined) process.env.BREVO_API_KEY = savedBrevoKey;
    if (savedSmtpHost !== undefined) process.env.SMTP_HOST = savedSmtpHost;
    if (createdCourtIds.length > 0) {
      await query(`DELETE FROM courts WHERE id = ANY($1::int[])`, [createdCourtIds]);
    }
    await closePool();
  });

  it('FR-46: enforces 403 isolation across MODERATOR, SUPPORT_ADMIN, SUPER_ADMIN, and non-admin roles', async () => {
    // Guest -> 401
    assert.equal((await request(app).get('/api/admin/courts/pending')).status, 401);
    assert.equal((await request(app).get('/api/admin/users')).status, 401);
    assert.equal((await request(app).get('/api/admin/stats')).status, 401);

    // Player & Owner -> 403 on all admin screens
    for (const cookie of [playerCookie, ownerCookie]) {
      assert.equal((await request(app).get('/api/admin/courts/pending').set('Cookie', cookie)).status, 403);
      assert.equal((await request(app).get('/api/admin/users').set('Cookie', cookie)).status, 403);
      assert.equal((await request(app).get('/api/admin/stats').set('Cookie', cookie)).status, 403);
    }

    // MODERATOR: allowed on pending courts, 403 on users & stats
    assert.equal((await request(app).get('/api/admin/courts/pending').set('Cookie', moderatorCookie)).status, 200);
    assert.equal((await request(app).get('/api/admin/users').set('Cookie', moderatorCookie)).status, 403);
    assert.equal((await request(app).get('/api/admin/stats').set('Cookie', moderatorCookie)).status, 403);

    // SUPPORT_ADMIN: allowed on users, 403 on pending courts, approve, reject & stats
    assert.equal((await request(app).get('/api/admin/users').set('Cookie', supportAdminCookie)).status, 200);
    assert.equal((await request(app).get('/api/admin/courts/pending').set('Cookie', supportAdminCookie)).status, 403);
    assert.equal((await request(app).post('/api/admin/courts/1/approve').set('Cookie', supportAdminCookie)).status, 403);
    assert.equal(
      (await request(app).post('/api/admin/courts/1/reject').set('Cookie', supportAdminCookie).send({ reason: 'No' })).status,
      403
    );
    assert.equal((await request(app).get('/api/admin/stats').set('Cookie', supportAdminCookie)).status, 403);

    // SUPER_ADMIN: allowed on all three screens
    assert.equal((await request(app).get('/api/admin/courts/pending').set('Cookie', superAdminCookie)).status, 200);
    assert.equal((await request(app).get('/api/admin/users').set('Cookie', superAdminCookie)).status, 200);
    assert.equal((await request(app).get('/api/admin/stats').set('Cookie', superAdminCookie)).status, 200);
  });

  it('FR-41: Moderator approves and rejects PENDING courts (with reason), emails owner, and approved court appears in search', async () => {
    // Owner creates two PENDING courts
    const c1Res = await request(app)
      .post('/api/owner/courts')
      .set('Cookie', ownerCookie)
      .send({
        venueId,
        sportId: padelSportId,
        name: 'Phase8 Approved Court',
        pricePerHour: 450,
        openTime: '09:00',
        closeTime: '22:00'
      });
    assert.equal(c1Res.status, 201);
    const courtApproveId = c1Res.body.court.id;

    const c2Res = await request(app)
      .post('/api/owner/courts')
      .set('Cookie', ownerCookie)
      .send({
        venueId,
        sportId: padelSportId,
        name: 'Phase8 Rejected Court',
        pricePerHour: 450,
        openTime: '09:00',
        closeTime: '22:00'
      });
    assert.equal(c2Res.status, 201);
    const courtRejectId = c2Res.body.court.id;
    createdCourtIds.push(courtApproveId, courtRejectId);

    // Both appear in pending list for Moderator
    const pendingRes = await request(app)
      .get('/api/admin/courts/pending')
      .set('Cookie', moderatorCookie);
    assert.equal(pendingRes.status, 200);
    const pendingIds = pendingRes.body.courts.map((c) => c.id);
    assert.ok(pendingIds.includes(courtApproveId));
    assert.ok(pendingIds.includes(courtRejectId));

    // Reject without reason -> 400
    const missingReason = await request(app)
      .post(`/api/admin/courts/${courtRejectId}/reject`)
      .set('Cookie', moderatorCookie)
      .send({ reason: '' });
    assert.equal(missingReason.status, 400);
    assert.equal(missingReason.body.code, 'REJECTION_REASON_REQUIRED');

    // Moderator approves court 1 -> emails owner & appears in public search
    emailService.clearOutbox();
    const approveRes = await request(app)
      .post(`/api/admin/courts/${courtApproveId}/approve`)
      .set('Cookie', moderatorCookie);
    assert.equal(approveRes.status, 200);
    assert.equal(approveRes.body.court.status, 'APPROVED');

    const approveEmails = emailService.getOutbox('owner@slotify.eg');
    assert.equal(approveEmails.length, 1);
    assert.match(approveEmails[0].text, /APPROVED/);

    const searchAfterApprove = await request(app).get('/api/courts');
    assert.ok(searchAfterApprove.body.courts.some((c) => c.id === courtApproveId));

    // Moderator rejects court 2 with reason -> emails owner with reason & remains hidden from search
    emailService.clearOutbox();
    const rejectRes = await request(app)
      .post(`/api/admin/courts/${courtRejectId}/reject`)
      .set('Cookie', moderatorCookie)
      .send({ reason: 'Missing lighting safety certificate' });
    assert.equal(rejectRes.status, 200);
    assert.equal(rejectRes.body.court.status, 'REJECTED');
    assert.equal(rejectRes.body.court.rejectionReason, 'Missing lighting safety certificate');

    const rejectEmails = emailService.getOutbox('owner@slotify.eg');
    assert.equal(rejectEmails.length, 1);
    assert.match(rejectEmails[0].text, /REJECTED/);
    assert.match(rejectEmails[0].text, /Missing lighting safety certificate/);

    const searchAfterReject = await request(app).get('/api/courts');
    assert.equal(searchAfterReject.body.courts.some((c) => c.id === courtRejectId), false);
  });

  it('FR-44 & Support Admin: users list is read-only without password_hash and stats return plain numbers for Super Admin', async () => {
    const usersRes = await request(app)
      .get('/api/admin/users')
      .set('Cookie', supportAdminCookie);
    assert.equal(usersRes.status, 200);
    assert.ok(usersRes.body.users.length >= 5);
    assert.equal(usersRes.body.users[0].passwordHash, undefined);
    assert.equal(usersRes.body.users[0].password_hash, undefined);

    const statsRes = await request(app)
      .get('/api/admin/stats')
      .set('Cookie', superAdminCookie);
    assert.equal(statsRes.status, 200);
    const s = statsRes.body.stats;
    assert.equal(typeof s.totalUsers, 'number');
    assert.equal(typeof s.totalCourts, 'number');
    assert.equal(typeof s.totalBookings, 'number');
    assert.equal(typeof s.totalCommissionEarned, 'number');
    assert.ok(s.totalUsers >= 5);
    assert.ok(s.totalCourts >= 3);
  });
});
