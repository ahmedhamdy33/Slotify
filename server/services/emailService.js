const nodemailer = require('nodemailer');

const devOutbox = [];
const MAX_OUTBOX_SIZE = 100;

/**
 * Check whether real SMTP credentials are configured in environment variables.
 *
 * @returns {boolean}
 */
function isSmtpConfigured() {
  return Boolean(process.env.SMTP_HOST && process.env.SMTP_HOST.trim());
}

/**
 * Build a Nodemailer transporter for SMTP or stream/console fallback in dev.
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
 * Send an email using Nodemailer over SMTP, or print it to the console in development
 * when SMTP settings are absent.
 *
 * @param {{ to: string, subject: string, text: string, html?: string }} options
 * @returns {Promise<{ to: string, subject: string, text: string, html?: string, mode: string }>}
 */
async function sendEmail({ to, subject, text, html }) {
  const from = process.env.SMTP_FROM || 'Slotify <noreply@slotify.eg>';
  const mailOptions = { from, to, subject, text, html };
  const transporter = createTransporter();

  const info = await transporter.sendMail(mailOptions);
  const mode = isSmtpConfigured() ? 'smtp' : 'console';

  if (mode === 'console') {
    console.log('========== [Slotify Email (Dev Console)] ==========');
    console.log(`From: ${from}`);
    console.log(`To: ${to}`);
    console.log(`Subject: ${subject}`);
    console.log('--- Body ---');
    console.log(text);
    console.log('===================================================');
  }

  const record = { from, to, subject, text, html, mode, messageId: info.messageId };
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
  isSmtpConfigured,
  sendEmail,
  sendOtpEmail,
  sendBookingConfirmationEmail,
  sendBookingCancellationEmail,
  getOutbox,
  clearOutbox
};
