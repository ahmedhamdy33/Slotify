const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const { createApp } = require('../server/app');

describe('Phase 0 - Health & Static Serving', () => {
  const app = createApp();

  it('GET /api/health returns 200 with ok status and Africa/Cairo timezone', async () => {
    const res = await request(app).get('/api/health');

    assert.equal(res.status, 200);
    assert.equal(res.body.status, 'ok');
    assert.equal(res.body.service, 'slotify');
    assert.equal(res.body.timezone, 'Africa/Cairo');
    assert.ok(res.body.timestamp);
  });

  it('GET / serves the public home page HTML', async () => {
    const res = await request(app).get('/');

    assert.equal(res.status, 200);
    assert.match(res.headers['content-type'], /text\/html/);
    assert.match(res.text, /Slotify/);
  });
});
