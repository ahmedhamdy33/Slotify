const { describe, it, beforeEach, afterEach, after } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const { createApp } = require('../server/app');
const { query, closePool } = require('../server/db');
const emailService = require('../server/services/emailService');

describe('Email Service - Brevo HTTPS API, Timeout & Transport Selection', () => {
  const app = createApp();
  const originalFetch = global.fetch;
  const savedEnv = {};
  const createdEmails = [];

  const ENV_KEYS = [
    'BREVO_API_KEY',
    'MAIL_FROM_EMAIL',
    'MAIL_FROM_NAME',
    'SMTP_HOST',
    'SMTP_PORT',
    'SMTP_USER',
    'SMTP_PASS',
    'SMTP_FROM'
  ];

  beforeEach(() => {
    for (const key of ENV_KEYS) {
      savedEnv[key] = process.env[key];
      delete process.env[key];
    }
    emailService.clearOutbox();
  });

  afterEach(() => {
    global.fetch = originalFetch;
    for (const key of ENV_KEYS) {
      if (savedEnv[key] === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = savedEnv[key];
      }
    }
    emailService.clearOutbox();
  });

  after(async () => {
    if (createdEmails.length > 0) {
      await query(
        `DELETE FROM otp_codes WHERE user_id IN (SELECT id FROM users WHERE LOWER(email) = ANY($1::text[]))`,
        [createdEmails.map((e) => e.toLowerCase())]
      );
      await query(
        `DELETE FROM users WHERE LOWER(email) = ANY($1::text[])`,
        [createdEmails.map((e) => e.toLowerCase())]
      );
    }
    await closePool();
  });

  it('uses Brevo HTTPS API when BREVO_API_KEY is set (taking priority over SMTP_HOST) and sends expected payload', async () => {
    process.env.BREVO_API_KEY = 'test-brevo-key';
    process.env.MAIL_FROM_EMAIL = 'hello@slotify.eg';
    process.env.MAIL_FROM_NAME = 'Slotify Cairo';
    process.env.SMTP_HOST = 'smtp.should-be-ignored.example';

    let capturedUrl = null;
    let capturedOptions = null;

    global.fetch = async (url, options) => {
      capturedUrl = url;
      capturedOptions = options;
      return {
        ok: true,
        status: 201,
        json: async () => ({ messageId: '<brevo-msg-123>' })
      };
    };

    const result = await emailService.sendEmail({
      to: 'player@example.com',
      subject: 'Test Subject',
      text: 'Plain body',
      html: '<p>HTML body</p>'
    });

    assert.equal(capturedUrl, 'https://api.brevo.com/v3/smtp/email');
    assert.equal(capturedOptions.method, 'POST');
    assert.equal(capturedOptions.headers['api-key'], 'test-brevo-key');
    assert.equal(capturedOptions.headers['Content-Type'], 'application/json');
    assert.ok(capturedOptions.signal instanceof AbortSignal, 'Expected AbortSignal timeout');

    const body = JSON.parse(capturedOptions.body);
    assert.deepEqual(body, {
      sender: { name: 'Slotify Cairo', email: 'hello@slotify.eg' },
      to: [{ email: 'player@example.com' }],
      subject: 'Test Subject',
      htmlContent: '<p>HTML body</p>',
      textContent: 'Plain body'
    });

    assert.equal(result.mode, 'brevo');
    assert.equal(result.messageId, '<brevo-msg-123>');
  });

  it('handles Brevo HTTP errors cleanly and /register returns 503 EMAIL_SEND_FAILED without hanging so resend-otp works', async () => {
    process.env.BREVO_API_KEY = 'bad-brevo-key';

    global.fetch = async () => ({
      ok: false,
      status: 401,
      statusText: 'Unauthorized',
      text: async () => '{"message":"Key not found"}'
    });

    await assert.rejects(
      () =>
        emailService.sendEmail({
          to: 'player@example.com',
          subject: 'Fail Test',
          text: 'Body'
        }),
      (err) => {
        assert.equal(err.code, 'EMAIL_SEND_FAILED');
        assert.equal(err.status, 401);
        return true;
      }
    );

    const stamp = String(Date.now()).slice(-7);
    const email = `brevo-fail-${stamp}@slotify-test.eg`;
    const mobile = `015${stamp}1`;
    createdEmails.push(email);

    const regRes = await request(app)
      .post('/api/auth/register')
      .send({
        name: 'Brevo Retry User',
        email,
        mobile,
        password: 'Password123',
        date_of_birth: '2000-02-02'
      });

    assert.equal(regRes.status, 503);
    assert.equal(regRes.body.code, 'EMAIL_SEND_FAILED');
    assert.equal(regRes.body.accountCreated, true);

    // Simulate Brevo recovering; user can immediately use resend-otp
    global.fetch = async () => ({
      ok: true,
      status: 201,
      json: async () => ({ messageId: '<brevo-retry-ok>' })
    });

    const resendRes = await request(app)
      .post('/api/auth/resend-otp')
      .send({ email });
    assert.equal(resendRes.status, 200);
  });

  it('rejects cleanly on Brevo timeout via AbortSignal', async () => {
    process.env.BREVO_API_KEY = 'test-brevo-key';

    global.fetch = async (_url, options) => {
      assert.ok(options.signal instanceof AbortSignal);
      const timeoutErr = new DOMException('The operation was aborted due to timeout', 'TimeoutError');
      throw timeoutErr;
    };

    await assert.rejects(
      () =>
        emailService.sendEmail({
          to: 'player@example.com',
          subject: 'Timeout Test',
          text: 'Body'
        }),
      (err) => {
        assert.equal(err.name, 'TimeoutError');
        return true;
      }
    );
  });

  it('falls back to console mode when neither BREVO_API_KEY nor SMTP_HOST is set', async () => {
    const result = await emailService.sendEmail({
      to: 'dev@example.com',
      subject: 'Console Fallback',
      text: 'Hello Dev'
    });

    assert.equal(result.mode, 'console');
    assert.equal(emailService.getOutbox('dev@example.com').length, 1);
  });
});
