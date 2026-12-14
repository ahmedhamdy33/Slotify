const fs = require('fs');
const path = require('path');
const { describe, it, after } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const { createApp } = require('../server/app');
const { closePool } = require('../server/db');

describe('Phase 3 - Frontend Shell, Bilingual i18n & Assets', () => {
  const app = createApp();
  const publicDir = path.join(__dirname, '..', 'public');

  after(async () => {
    await closePool();
  });

  const pages = [
    '/',
    '/index.html',
    '/search.html',
    '/court.html',
    '/booking.html',
    '/payment.html',
    '/receipt.html',
    '/my-bookings.html',
    '/owner.html',
    '/admin.html',
    '/login.html',
    '/register.html',
    '/otp.html',
    '/profile.html',
    '/about.html',
    '/404.html',
    '/error.html'
  ];

  for (const pagePath of pages) {
    it(`serves ${pagePath} with 200 HTML and no inline style/script blocks`, async () => {
      const res = await request(app).get(pagePath);
      assert.equal(res.status, 200);
      assert.match(res.headers['content-type'], /text\/html/);
      assert.match(res.text, /id="site-header"/);
      assert.match(res.text, /id="site-footer"/);
      assert.doesNotMatch(res.text, /<style[\s>]/i);
      assert.doesNotMatch(res.text, /<script(?![^>]*\bsrc=)[^>]*>/i);
    });
  }

  it('serves ar.json and en.json with identical translation key coverage (NFR-11)', async () => {
    const [arRes, enRes] = await Promise.all([
      request(app).get('/i18n/ar.json'),
      request(app).get('/i18n/en.json')
    ]);

    assert.equal(arRes.status, 200);
    assert.equal(enRes.status, 200);

    const ar = arRes.body;
    const en = enRes.body;

    assert.deepEqual(Object.keys(ar).sort(), Object.keys(en).sort());
    assert.deepEqual(Object.keys(ar.nav).sort(), Object.keys(en.nav).sort());
    assert.deepEqual(Object.keys(ar.roles).sort(), Object.keys(en.roles).sort());
    assert.deepEqual(Object.keys(ar.search).sort(), Object.keys(en.search).sort());
    assert.deepEqual(Object.keys(ar.court).sort(), Object.keys(en.court).sort());
    assert.deepEqual(Object.keys(ar.booking).sort(), Object.keys(en.booking).sort());
    assert.deepEqual(Object.keys(ar.payment).sort(), Object.keys(en.payment).sort());
    assert.deepEqual(Object.keys(ar.receipt).sort(), Object.keys(en.receipt).sort());
    assert.deepEqual(Object.keys(ar.myBookings).sort(), Object.keys(en.myBookings).sort());
    assert.deepEqual(Object.keys(ar.owner).sort(), Object.keys(en.owner).sort());
    assert.deepEqual(Object.keys(ar.admin).sort(), Object.keys(en.admin).sort());
    assert.deepEqual(Object.keys(ar.notFound).sort(), Object.keys(en.notFound).sort());
    assert.deepEqual(Object.keys(ar.errorPage).sort(), Object.keys(en.errorPage).sort());
    assert.deepEqual(Object.keys(ar.errors).sort(), Object.keys(en.errors).sort());
    assert.deepEqual(Object.keys(ar.home.sportsList).sort(), Object.keys(en.home.sportsList).sort());
    assert.equal(ar.home.sampleCourts.length, en.home.sampleCourts.length);
  });

  it('serves stylesheet and all client modules with 200', async () => {
    const assets = [
      '/css/styles.css',
      '/js/i18n.js',
      '/js/api.js',
      '/js/validation.js',
      '/js/layout.js',
      '/js/home.js',
      '/js/search.js',
      '/js/slot-selection.js',
      '/js/court.js',
      '/js/booking.js',
      '/js/payment.js',
      '/js/receipt.js',
      '/js/my-bookings.js',
      '/js/owner.js',
      '/js/admin.js',
      '/js/login.js',
      '/js/register.js',
      '/js/otp.js',
      '/js/profile.js'
    ];

    for (const asset of assets) {
      const res = await request(app).get(asset);
      assert.equal(res.status, 200, `Expected 200 for ${asset}`);
    }

    assert.ok(fs.existsSync(path.join(publicDir, 'css', 'styles.css')));
  });
});
