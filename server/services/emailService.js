const nodemailer = require('nodemailer');

const BREVO_ENDPOINT = 'https://api.brevo.com/v3/smtp/email';
const EMAIL_TIMEOUT_MS = 10000;

const devOutbox = [];
const MAX_OUTBOX_SIZE = 100;

/**
 * Check whether Brevo HTTPS API key is configured.
 *
 * @returns {boolean}
 */
function isBrevoConfigured() {
  return Boolean(process.env.BREVO_API_KEY && process.env.BREVO_API_KEY.trim());
}

/**
 * Check whether real SMTP credentials are configured in environment variables.
 *
 * @returns {boolean}
 */
function isSmtpConfigured() {
  return Boolean(process.env.SMTP_HOST && process.env.SMTP_HOST.trim());
}

/**
 * Resolve sender name, email, and formatted header from environment variables.
 *
 * @returns {{ name: string, email: string, formatted: string }}
 */
function resolveSender() {
  const email = (process.env.MAIL_FROM_EMAIL && process.env.MAIL_FROM_EMAIL.trim()) || 'noreply@slotify.eg';
  const name = (process.env.MAIL_FROM_NAME && process.env.MAIL_FROM_NAME.trim()) || 'Slotify';
  const formatted = process.env.SMTP_FROM || `${name} <${email}>`;
  return { name, email, formatted };
}

/**
 * Build a Nodemailer transporter for SMTP or JSON/console fallback in dev.
 *
 * @returns {import('nodemailer').Transporter}
 */
function createTransporter() {
  if (isSmtpConfigured()) {
    const port = Number(process.env.SMTP_PORT) || 587;
    return nodemailer.createTransport({
      host: process.env.SMTP_HOST.trim(),
      port,
      secure: port === 465,
      connectionTimeout: EMAIL_TIMEOUT_MS,
      greetingTimeout: EMAIL_TIMEOUT_MS,
      socketTimeout: EMAIL_TIMEOUT_MS,
      auth: process.env.SMTP_USER
        ? {
            user: process.env.SMTP_USER,
            pass: process.env.SMTP_PASS || ''
          }
        : undefined
    });
  }

  // Development fallback: JSON transport lets us format and print the full email to console
  return nodemailer.createTransport({ jsonTransport: true });
}

/**
 * Send an email via Brevo HTTPS API with a 10-second AbortSignal timeout.
 *
 * @param {{ sender: { name: string, email: string }, to: string, subject: string, text: string, html?: string }} params
 * @returns {Promise<{ messageId?: string }>}
 */
async function sendViaBrevo({ sender, to, subject, text, html }) {
  const response = await fetch(BREVO_ENDPOINT, {
    method: 'POST',
    headers: {
      'api-key': process.env.BREVO_API_KEY.trim(),
      'Content-Type': 'application/json',
      Accept: 'application/json'
    },
    body: JSON.stringify({
      sender: { name: sender.name, email: sender.email },
      to: [{ email: to }],
      subject,
      htmlContent: html || text,
      textContent: text
    }),
    signal: AbortSignal.timeout(EMAIL_TIMEOUT_MS)
  });

  if (!response.ok) {
    let errorBody = '';
    try {
      errorBody = await response.text();
    } catch {
      errorBody = '';
    }
    const err = new Error(`Brevo API error (${response.status}): ${errorBody || response.statusText}`);
    err.status = response.status;
    err.code = 'EMAIL_SEND_FAILED';
    throw err;
  }

  try {
    return await response.json();
  } catch {
    return {};
  }
}

/**
 * Send an email via Nodemailer (SMTP or console JSON transport) bounded by a 10-second timeout.
 *
 * @param {{ from: string, to: string, subject: string, text: string, html?: string }} mailOptions
 * @returns {Promise<{ messageId?: string }>}
 */
async function sendViaNodemailer(mailOptions) {
  const transporter = createTransporter();
  const signal = AbortSignal.timeout(EMAIL_TIMEOUT_MS);

  return new Promise((resolve, reject) => {
    const onAbort = () => {
      const timeoutErr = new Error('SMTP email send timed out after 10000ms');
      timeoutErr.code = 'ETIMEDOUT';
      reject(timeoutErr);
    };

    if (signal.aborted) {
      onAbort();
      return;
    }

    signal.addEventListener('abort', onAbort, { once: true });

    transporter.sendMail(mailOptions).then(
      (info) => {
        signal.removeEventListener('abort', onAbort);
        resolve(info);
      },
      (err) => {
        signal.removeEventListener('abort', onAbort);
        reject(err);
      }
    );
  });
}

/**
 * Send an email using:
 * 1. Brevo HTTPS API (when BREVO_API_KEY is set),
 * 2. Nodemailer over SMTP (when SMTP_HOST is set),
 * 3. Console output (development fallback).
 *
 * @param {{ to: string, subject: string, text: string, html?: string }} options
 * @returns {Promise<{ from: string, to: string, subject: string, text: string, html?: string, mode: string, messageId?: string }>}
 */
async function sendEmail({ to, subject, text, html }) {
  const sender = resolveSender();
  let mode;
  let info = {};

  if (isBrevoConfigured()) {
    mode = 'brevo';
    info = await sendViaBrevo({ sender, to, subject, text, html });
  } else if (isSmtpConfigured()) {
    mode = 'smtp';
    info = await sendViaNodemailer({ from: sender.formatted, to, subject, text, html });
  } else {
    mode = 'console';
    info = await sendViaNodemailer({ from: sender.formatted, to, subject, text, html });
    console.log('========== [Slotify Email (Dev Console)] ==========');
    console.log(`From: ${sender.formatted}`);
    console.log(`To: ${to}`);
    console.log(`Subject: ${subject}`);
    console.log('--- Body ---');
    console.log(text);
    console.log('===================================================');
  }

  const record = {
    from: sender.formatted,
    to,
    subject,
    text,
    html,
    mode,
    messageId: info.messageId
  };
  devOutbox.push(record);
  if (devOutbox.length > MAX_OUTBOX_SIZE) {
    devOutbox.shift();
  }
  return record;
}

/**
 * Send the 6-digit registration verification OTP email (5-minute validity).
 *
 * @param {{ to: string, name: string, otp: string }} params
 */
async function sendOtpEmail({ to, name, otp }) {
  const subject = 'Slotify — Verify your email address (OTP)';
  const text = [
    `Hello ${name},`,
    '',
    `Your Slotify verification code is: ${otp}`,
    'This code expires in 5 minutes.',
    '',
    'If you did not create a Slotify account, please ignore this email.'
  ].join('\n');

  const html = `
    <p>Hello ${name},</p>
    <p>Your Slotify verification code is: <strong>${otp}</strong></p>
    <p>This code expires in 5 minutes.</p>
  `;

  return sendEmail({ to, subject, text, html });
}

/**
 * FR-21 / FR-49: Send instant booking confirmation email with receipt summary.
 *
 * @param {{ to: string, name: string, booking: object }} params
 */
async function sendBookingConfirmationEmail({ to, name, booking }) {
  const subject = `Slotify — Booking Confirmed (${booking.bookingNumber})`;
  const text = [
    `Hello ${name},`,
    '',
    'Your court booking on Slotify is CONFIRMED.',
    `Booking Number: ${booking.bookingNumber}`,
    `Court: ${booking.courtName} (${booking.venueName})`,
    `Date: ${booking.date}`,
    `Time: ${booking.startTime} - ${booking.endTime} (Africa/Cairo)`,
    `Total Price: ${booking.totalPrice.toFixed(2)} EGP`,
    `Deposit Paid (15%): ${booking.depositAmount.toFixed(2)} EGP`,
    `Remaining at Venue: ${booking.remainingAmount.toFixed(2)} EGP`,
    '',
    'Thank you for booking with Slotify.'
  ].join('\n');

  const html = `
    <p>Hello ${name},</p>
    <p>Your court booking on Slotify is <strong>CONFIRMED</strong>.</p>
    <ul>
      <li><strong>Booking Number:</strong> ${booking.bookingNumber}</li>
      <li><strong>Court:</strong> ${booking.courtName} (${booking.venueName})</li>
      <li><strong>Date:</strong> ${booking.date}</li>
      <li><strong>Time:</strong> ${booking.startTime} - ${booking.endTime} (Africa/Cairo)</li>
      <li><strong>Total Price:</strong> ${booking.totalPrice.toFixed(2)} EGP</li>
      <li><strong>Deposit Paid (15%):</strong> ${booking.depositAmount.toFixed(2)} EGP</li>
      <li><strong>Remaining at Venue:</strong> ${booking.remainingAmount.toFixed(2)} EGP</li>
    </ul>
  `;

  return sendEmail({ to, subject, text, html });
}

/**
 * FR-25 to FR-28, FR-49: Send booking cancellation email indicating deposit outcome.
 *
 * @param {{ to: string, name: string, booking: object }} params
 */
async function sendBookingCancellationEmail({ to, name, booking }) {
  const subject = `Slotify — Booking Cancelled (${booking.bookingNumber})`;
  const depositOutcome =
    booking.depositStatus === 'RETURNED'
      ? `Deposit Status: RETURNED (${booking.depositAmount.toFixed(2)} EGP — cancelled >= 5 hours before start)`
      : `Deposit Status: FORFEITED (${booking.depositAmount.toFixed(2)} EGP — cancelled < 5 hours before start)`;

  const text = [
    `Hello ${name},`,
    '',
    'Your Slotify booking has been CANCELLED.',
    `Booking Number: ${booking.bookingNumber}`,
    `Court: ${booking.courtName} (${booking.venueName})`,
    `Date: ${booking.date}`,
    `Time: ${booking.startTime} - ${booking.endTime} (Africa/Cairo)`,
    depositOutcome,
    '',
    'The time slot has been released.'
  ].join('\n');

  const html = `
    <p>Hello ${name},</p>
    <p>Your Slotify booking has been <strong>CANCELLED</strong>.</p>
    <ul>
      <li><strong>Booking Number:</strong> ${booking.bookingNumber}</li>
      <li><strong>Court:</strong> ${booking.courtName} (${booking.venueName})</li>
      <li><strong>Date:</strong> ${booking.date}</li>
      <li><strong>Time:</strong> ${booking.startTime} - ${booking.endTime} (Africa/Cairo)</li>
      <li><strong>${depositOutcome}</strong></li>
    </ul>
  `;

  return sendEmail({ to, subject, text, html });
}

/**
 * FR-41: Send court approval or rejection notification email to the court owner.
 *
 * @param {{ to: string, name: string, courtName: string, venueName: string, decision: 'APPROVED'|'REJECTED', reason?: string }} params
 */
async function sendCourtModerationEmail({ to, name, courtName, venueName, decision, reason }) {
  const isApproved = decision === 'APPROVED';
  const subject = isApproved
    ? `Slotify — Court Approved (${courtName})`
    : `Slotify — Court Rejected (${courtName})`;

  const lines = [
    `Hello ${name},`,
    '',
    isApproved
      ? `Your court "${courtName}" at "${venueName}" has been APPROVED and is now visible in public search.`
      : `Your court "${courtName}" at "${venueName}" has been REJECTED.`
  ];
  if (!isApproved && reason) {
    lines.push(`Reason: ${reason}`);
  }
  lines.push('', 'Slotify Moderation Team');

  const text = lines.join('\n');
  const html = `
    <p>Hello ${name},</p>
    <p>Your court <strong>${courtName}</strong> (${venueName}) has been <strong>${decision}</strong>.</p>
    ${!isApproved && reason ? `<p><strong>Reason:</strong> ${reason}</p>` : ''}
  `;

  return sendEmail({ to, subject, text, html });
}

/**
 * Retrieve captured emails from the in-memory outbox (used for verification in tests).
 *
 * @param {string} [to]
 * @returns {Array<object>}
 */
function getOutbox(to) {
  if (!to) return [...devOutbox];
  const target = to.trim().toLowerCase();
  return devOutbox.filter((item) => item.to.toLowerCase() === target);
}

/**
 * Clear the in-memory email outbox.
 */
function clearOutbox() {
  devOutbox.length = 0;
}

module.exports = {
  BREVO_ENDPOINT,
  EMAIL_TIMEOUT_MS,
  isBrevoConfigured,
  isSmtpConfigured,
  sendEmail,
  sendOtpEmail,
  sendBookingConfirmationEmail,
  sendBookingCancellationEmail,
  sendCourtModerationEmail,
  getOutbox,
  clearOutbox
};
