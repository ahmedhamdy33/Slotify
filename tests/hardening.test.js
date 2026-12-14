const { describe, it, after } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const { createApp } = require('../server/app');
const { closePool } = require('../server/db');

describe('Phase 11 - Security Hardening (Helmet CSP, Rate Limiting, Bilingual 404/500)', () => {
  const app = createApp();

  after(async () => {
    await closePool();
  });

  it('sets Helmet security headers and CSP allowing Google Fonts, Chart.js CDN, and self/data/https images (NFR-08)', async () => {
    const res = await request(app).get('/');
    assert.equal(res.status, 200);

    assert.equal(res.headers['x-content-type-options'], 'nosniff');
    const csp = res.headers['content-security-policy'];
    assert.ok(csp, 'Expected Content-Security-Policy header');
    assert.match(csp, /script-src[^;]*'self'[^;]*https:\/\/cdn\.jsdelivr\.net/);
    assert.match(csp, /style-src[^;]*'self'[^;]*https:\/\/fonts\.googleapis\.com/);
    assert.match(csp, /font-src[^;]*'self'[^;]*https:\/\/fonts\.gstatic\.com/);
    assert.match(csp, /img-src[^;]*'self'[^;]*data:[^;]*https:/);
    assert.doesNotMatch(csp, /'unsafe-inline'/);
  });

  it('rate-limits /api/auth/login, /api/auth/verify-otp, and /api/auth/resend-otp with HTTP 429 and RATE_LIMIT_EXCEEDED', async () => {
    const limitedApp = createApp({
      authRateLimit: { limit: 2, windowMs: 60_000, forceEnable: true }
    });

    const endpoints = [
      { path: '/api/auth/login', body: { mobile: '01000000000', password: 'wrong' } },
      { path: '/api/auth/verify-otp', body: { email: 'none@example.com', otp: '123456' } },
      { path: '/api/auth/resend-otp', body: { email: 'none@example.com' } }
    ];

    for (const ep of endpoints) {
      const r1 = await request(limitedApp).post(ep.path).send(ep.body);
      assert.notEqual(r1.status, 429, `1st request to ${ep.path} should not be rate-limited`);

      const r2 = await request(limitedApp).post(ep.path).send(ep.body);
      assert.notEqual(r2.status, 429, `2nd request to ${ep.path} should not be rate-limited`);

      const r3 = await request(limitedApp).post(ep.path).send(ep.body);
      assert.equal(r3.status, 429, `3rd request to ${ep.path} must return 429`);
      assert.equal(r3.body.code, 'RATE_LIMIT_EXCEEDED');
    }
  });

  it('serves bilingual 404 page for unknown web routes and JSON 404 for unknown API routes', async () => {
    const webRes = await request(app).get('/this-page-does-not-exist');
    assert.equal(webRes.status, 404);
    assert.match(webRes.headers['content-type'], /text\/html/);
    assert.match(webRes.text, /data-i18n="notFound\.heading"/);
    assert.match(webRes.text, /data-i18n="notFound\.homeBtn"/);

    const apiRes = await request(app).get('/api/this-endpoint-does-not-exist');
    assert.equal(apiRes.status, 404);
    assert.equal(apiRes.body.code, 'NOT_FOUND');
  });

  it('returns friendly JSON without stack traces on malformed JSON', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .set('Content-Type', 'application/json')
      .send('{invalid-json');

    assert.equal(res.status, 400);
    assert.equal(res.body.code, 'INVALID_JSON');
    assert.equal(res.body.stack, undefined);
  });
});
