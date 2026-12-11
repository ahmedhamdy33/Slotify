const crypto = require('crypto');
const express = require('express');
const bcrypt = require('bcrypt');
const { query, withTransaction } = require('../db');
const clock = require('../utils/clock');
const emailService = require('../services/emailService');
const { setSessionCookie, clearSessionCookie } = require('../services/sessionService');
const { USER_PUBLIC_COLUMNS, serializeUser } = require('../utils/userSerializer');
const {
  normalizeEmail,
  isValidEmail,
  isValidEgyptianMobile,
  isValidPassword,
  isValidName,
  isValidDateOfBirth,
  isValidOtp,
  isValidPhoto
} = require('../utils/validation');

const router = express.Router();

const BCRYPT_ROUNDS = 10;
const OTP_TTL_MS = 5 * 60 * 1000; // 5 minutes
const PUBLIC_ROLES = new Set(['PLAYER', 'OWNER']);

/**
 * Generate a 6-digit numeric OTP string.
 *
 * @returns {string}
 */
function generateOtpCode() {
  return String(crypto.randomInt(100000, 1000000));
}

/**
 * Create a hashed 6-digit OTP record with a 5-minute expiry inside the provided DB transaction.
 *
 * @param {import('pg').PoolClient} client
 * @param {{ userId: number, now: Date }} params
 * @returns {Promise<string>} Plaintext OTP to dispatch via emailService.
 */
async function createOtpRecord(client, { userId, now }) {
  const otp = generateOtpCode();
  const otpHash = await bcrypt.hash(otp, BCRYPT_ROUNDS);
  const expiresAt = new Date(now.getTime() + OTP_TTL_MS);

  await client.query(
    `INSERT INTO otp_codes (user_id, code_hash, expires_at, created_at)
     VALUES ($1, $2, $3, $4)`,
    [userId, otpHash, expiresAt, now]
  );

  return otp;
}

/**
 * FR-01: Register a new Player or Court Owner account (inactive until email OTP is verified).
 */
router.post('/register', async (req, res, next) => {
  try {
    const { name, email, mobile, password, photo } = req.body || {};
    const dateOfBirth = req.body?.date_of_birth ?? req.body?.dateOfBirth;
    const requestedRole = req.body?.role ? String(req.body.role).trim().toUpperCase() : 'PLAYER';

    if (requestedRole === 'ADMIN') {
      return res.status(403).json({
        error: 'Cannot self-register as an administrator',
        code: 'ROLE_NOT_ALLOWED'
      });
    }
    if (!PUBLIC_ROLES.has(requestedRole)) {
      return res.status(400).json({
        error: 'Role must be PLAYER or OWNER',
        code: 'INVALID_ROLE',
        field: 'role'
      });
    }
    if (!isValidName(name)) {
      return res.status(400).json({
        error: 'Name must be between 2 and 120 characters',
        code: 'INVALID_NAME',
        field: 'name'
      });
    }
    if (!isValidEmail(email)) {
      return res.status(400).json({
        error: 'Please enter a valid email address',
        code: 'INVALID_EMAIL',
        field: 'email'
      });
    }
    if (!isValidEgyptianMobile(mobile)) {
      return res.status(400).json({
        error: 'Mobile must be an 11-digit Egyptian number starting with 010, 011, 012, or 015',
        code: 'INVALID_MOBILE',
        field: 'mobile'
      });
    }
    if (!isValidPassword(password)) {
      return res.status(400).json({
        error: 'Password must be at least 8 characters and include both letters and digits',
        code: 'WEAK_PASSWORD',
        field: 'password'
      });
    }
    const now = clock.now();
    if (!isValidDateOfBirth(dateOfBirth, now)) {
      return res.status(400).json({
        error: 'Please enter a valid date of birth in YYYY-MM-DD format',
        code: 'INVALID_DOB',
        field: 'date_of_birth'
      });
    }
    if (!isValidPhoto(photo)) {
      return res.status(400).json({
        error: 'Profile photo must be a valid image URL or base64 image',
        code: 'INVALID_PHOTO',
        field: 'photo'
      });
    }

    const cleanName = name.trim();
    const cleanEmail = normalizeEmail(email);
    const cleanMobile = mobile.trim();
    const cleanPhoto = photo && String(photo).trim() ? String(photo).trim() : null;

    const existing = await query(
      `SELECT id, LOWER(email) AS email, mobile
       FROM users
       WHERE LOWER(email) = $1 OR mobile = $2
       LIMIT 1`,
      [cleanEmail, cleanMobile]
    );

    if (existing.rows.length > 0) {
      const dup = existing.rows[0];
      const isEmailDup = dup.email === cleanEmail;
      return res.status(409).json({
        error: isEmailDup
          ? 'Email address is already registered'
          : 'Mobile number is already registered',
        code: isEmailDup ? 'EMAIL_EXISTS' : 'MOBILE_EXISTS',
        field: isEmailDup ? 'email' : 'mobile'
      });
    }

    const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);

    const { createdUser, otp } = await withTransaction(async (client) => {
      const userRes = await client.query(
        `INSERT INTO users (
           name, email, mobile, password_hash, date_of_birth, photo,
           role, admin_type, is_verified, is_active, is_deleted
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, NULL, FALSE, FALSE, FALSE)
         RETURNING ${USER_PUBLIC_COLUMNS}`,
        [cleanName, cleanEmail, cleanMobile, passwordHash, dateOfBirth.trim(), cleanPhoto, requestedRole]
      );
      const user = userRes.rows[0];
      const generatedOtp = await createOtpRecord(client, { userId: user.id, now });

      return { createdUser: user, otp: generatedOtp };
    });

    try {
      await emailService.sendOtpEmail({
        to: cleanEmail,
        name: cleanName,
        otp
      });
    } catch (mailErr) {
      console.error('Failed to send OTP email during registration:', mailErr);
      return res.status(503).json({
        error: 'Account was created, but we could not send the verification email right now. Please try Resend OTP.',
        code: 'EMAIL_SEND_FAILED',
        accountCreated: true,
        user: serializeUser(createdUser)
      });
    }

    return res.status(201).json({
      message: 'Registration successful. Enter the 6-digit OTP sent to your email.',
      user: serializeUser(createdUser)
    });
  } catch (err) {
    if (err && err.code === '23505') {
      return res.status(409).json({
        error: 'Email or mobile number is already registered',
        code: 'DUPLICATE_ACCOUNT'
      });
    }
    return next(err);
  }
});

/**
 * Find a non-deleted user by email or mobile identifier.
 */
async function findUserByIdentifier({ email, mobile }) {
  if (email && isValidEmail(email)) {
    const res = await query(
      `SELECT ${USER_PUBLIC_COLUMNS} FROM users WHERE LOWER(email) = $1 AND is_deleted = FALSE LIMIT 1`,
      [normalizeEmail(email)]
    );
    return res.rows[0] || null;
  }
  if (mobile && isValidEgyptianMobile(mobile)) {
    const res = await query(
      `SELECT ${USER_PUBLIC_COLUMNS} FROM users WHERE mobile = $1 AND is_deleted = FALSE LIMIT 1`,
      [mobile.trim()]
    );
    return res.rows[0] || null;
  }
  return null;
}

/**
 * FR-02: Verify 6-digit email OTP to activate the user account.
 */
router.post('/verify-otp', async (req, res, next) => {
  try {
    const { email, mobile, otp } = req.body || {};

    if (!isValidOtp(otp)) {
      return res.status(400).json({
        error: 'OTP must be a 6-digit code',
        code: 'OTP_INVALID_FORMAT',
        field: 'otp'
      });
    }

    const user = await findUserByIdentifier({ email, mobile });
    if (!user) {
      return res.status(404).json({
        error: 'Account not found',
        code: 'USER_NOT_FOUND'
      });
    }

    if (user.is_verified) {
      return res.status(400).json({
        error: 'Account is already verified',
        code: 'ALREADY_VERIFIED'
      });
    }

    const otpRes = await query(
      `SELECT id, code_hash, expires_at
       FROM otp_codes
       WHERE user_id = $1 AND used_at IS NULL
       ORDER BY created_at DESC, id DESC
       LIMIT 1`,
      [user.id]
    );

    if (otpRes.rows.length === 0) {
      return res.status(400).json({
        error: 'No active OTP code found. Please request a new one.',
        code: 'OTP_NOT_FOUND'
      });
    }

    const otpRow = otpRes.rows[0];
    const now = clock.now();
    if (new Date(otpRow.expires_at).getTime() <= now.getTime()) {
      return res.status(400).json({
        error: 'OTP code has expired. Please request a new one.',
        code: 'OTP_EXPIRED'
      });
    }

    const matches = await bcrypt.compare(otp.trim(), otpRow.code_hash);
    if (!matches) {
      return res.status(400).json({
        error: 'Incorrect OTP code',
        code: 'OTP_INVALID'
      });
    }

    const activatedUser = await withTransaction(async (client) => {
      await client.query(
        `UPDATE otp_codes SET used_at = $1 WHERE id = $2`,
        [now, otpRow.id]
      );
      const updated = await client.query(
        `UPDATE users
         SET is_verified = TRUE, is_active = TRUE, updated_at = $1
         WHERE id = $2
         RETURNING ${USER_PUBLIC_COLUMNS}`,
        [now, user.id]
      );
      return updated.rows[0];
    });

    return res.status(200).json({
      message: 'Account verified and activated successfully',
      verified: true,
      user: serializeUser(activatedUser)
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * FR-02: Issue a fresh 6-digit OTP for an unverified account.
 */
router.post('/resend-otp', async (req, res, next) => {
  try {
    const { email, mobile } = req.body || {};
    const user = await findUserByIdentifier({ email, mobile });

    if (!user) {
      return res.status(404).json({
        error: 'Account not found',
        code: 'USER_NOT_FOUND'
      });
    }
    if (user.is_verified) {
      return res.status(400).json({
        error: 'Account is already verified',
        code: 'ALREADY_VERIFIED'
      });
    }

    const now = clock.now();

    const otp = await withTransaction(async (client) => {
      await client.query(
        `UPDATE otp_codes SET used_at = $1 WHERE user_id = $2 AND used_at IS NULL`,
        [now, user.id]
      );
      return createOtpRecord(client, { userId: user.id, now });
    });

    try {
      await emailService.sendOtpEmail({
        to: user.email,
        name: user.name,
        otp
      });
    } catch (mailErr) {
      console.error('Failed to resend OTP email:', mailErr);
      return res.status(503).json({
        error: 'Could not send verification email right now. Please try again shortly.',
        code: 'EMAIL_SEND_FAILED'
      });
    }

    return res.status(200).json({
      message: 'A new 6-digit OTP has been sent to your email'
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * FR-03: Log in using mobile number and password, issuing an httpOnly cookie session.
 */
router.post('/login', async (req, res, next) => {
  try {
    const { mobile, password } = req.body || {};

    if (!isValidEgyptianMobile(mobile)) {
      return res.status(400).json({
        error: 'Please enter a valid 11-digit Egyptian mobile number',
        code: 'INVALID_MOBILE',
        field: 'mobile'
      });
    }
    if (typeof password !== 'string' || password.length === 0) {
      return res.status(400).json({
        error: 'Password is required',
        code: 'PASSWORD_REQUIRED',
        field: 'password'
      });
    }

    const result = await query(
      `SELECT ${USER_PUBLIC_COLUMNS}, password_hash
       FROM users
       WHERE mobile = $1 AND is_deleted = FALSE
       LIMIT 1`,
      [mobile.trim()]
    );
    const user = result.rows[0];

    if (!user) {
      return res.status(401).json({
        error: 'Invalid mobile number or password',
        code: 'INVALID_CREDENTIALS'
      });
    }

    const passwordMatches = await bcrypt.compare(password, user.password_hash);
    if (!passwordMatches) {
      return res.status(401).json({
        error: 'Invalid mobile number or password',
        code: 'INVALID_CREDENTIALS'
      });
    }

    if (!user.is_verified || !user.is_active) {
      return res.status(403).json({
        error: 'Account is inactive or not yet verified',
        code: 'ACCOUNT_INACTIVE'
      });
    }

    setSessionCookie(res, user.id, clock.now().getTime());

    return res.status(200).json({
      message: 'Logged in successfully',
      user: serializeUser(user)
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * FR-04: Log out and clear session cookie.
 */
router.post('/logout', (_req, res) => {
  clearSessionCookie(res);
  return res.status(200).json({
    message: 'Logged out successfully'
  });
});

/**
 * Return the currently authenticated user, or null for Guests.
 */
router.get('/me', (req, res) => {
  return res.status(200).json({
    user: req.user || null
  });
});

module.exports = router;
