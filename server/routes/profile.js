const express = require('express');
const { query } = require('../db');
const clock = require('../utils/clock');
const { requireAuth } = require('../middleware/auth');
const { USER_PUBLIC_COLUMNS, serializeUser } = require('../utils/userSerializer');
const {
  normalizeEmail,
  isValidEmail,
  isValidName,
  isValidPhoto
} = require('../utils/validation');

const router = express.Router();

router.use(requireAuth);

/**
 * FR-05: View authenticated user's profile.
 */
router.get('/', (req, res) => {
  return res.status(200).json({ user: req.user });
});

/**
 * FR-05: Update authenticated user's name, email, and optional profile photo.
 */
async function updateProfileHandler(req, res, next) {
  try {
    const body = req.body || {};
    const nextName = body.name !== undefined ? body.name : req.user.name;
    const nextEmail = body.email !== undefined ? body.email : req.user.email;
    const nextPhoto = body.photo !== undefined ? body.photo : req.user.photo;

    if (!isValidName(nextName)) {
      return res.status(400).json({
        error: 'Name must be between 2 and 120 characters',
        code: 'INVALID_NAME',
        field: 'name'
      });
    }
    if (!isValidEmail(nextEmail)) {
      return res.status(400).json({
        error: 'Please enter a valid email address',
        code: 'INVALID_EMAIL',
        field: 'email'
      });
    }
    if (!isValidPhoto(nextPhoto)) {
      return res.status(400).json({
        error: 'Profile photo must be a valid image URL or base64 image',
        code: 'INVALID_PHOTO',
        field: 'photo'
      });
    }

    const cleanName = nextName.trim();
    const cleanEmail = normalizeEmail(nextEmail);
    const cleanPhoto = nextPhoto && String(nextPhoto).trim() ? String(nextPhoto).trim() : null;

    const dup = await query(
      `SELECT id FROM users WHERE LOWER(email) = $1 AND id <> $2 LIMIT 1`,
      [cleanEmail, req.user.id]
    );
    if (dup.rows.length > 0) {
      return res.status(409).json({
        error: 'Email address is already in use by another account',
        code: 'EMAIL_EXISTS',
        field: 'email'
      });
    }

    const updated = await query(
      `UPDATE users
       SET name = $1, email = $2, photo = $3, updated_at = $4
       WHERE id = $5 AND is_deleted = FALSE
       RETURNING ${USER_PUBLIC_COLUMNS}`,
      [cleanName, cleanEmail, cleanPhoto, clock.now(), req.user.id]
    );

    if (updated.rows.length === 0) {
      return res.status(404).json({
        error: 'Account not found',
        code: 'USER_NOT_FOUND'
      });
    }

    req.user = serializeUser(updated.rows[0]);
    return res.status(200).json({
      message: 'Profile updated successfully',
      user: req.user
    });
  } catch (err) {
    if (err && err.code === '23505') {
      return res.status(409).json({
        error: 'Email address is already in use',
        code: 'EMAIL_EXISTS',
        field: 'email'
      });
    }
    return next(err);
  }
}

router.patch('/', updateProfileHandler);
router.put('/', updateProfileHandler);

module.exports = router;
