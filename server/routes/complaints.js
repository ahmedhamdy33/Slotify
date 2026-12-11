const express = require('express');
const { query } = require('../db');
const clock = require('../utils/clock');
const { requireRole } = require('../middleware/auth');

const router = express.Router();

/**
 * FR-47: Submit a complaint (available to Player and Court Owner accounts).
 */
router.post('/', requireRole('PLAYER', 'OWNER'), async (req, res, next) => {
  try {
    const subject = typeof req.body?.subject === 'string' ? req.body.subject.trim() : '';
    const description = typeof req.body?.description === 'string' ? req.body.description.trim() : '';

    if (subject.length < 3 || subject.length > 200) {
      return res.status(400).json({
        error: 'Subject must be between 3 and 200 characters',
        code: 'INVALID_SUBJECT',
        field: 'subject'
      });
    }
    if (description.length < 5) {
      return res.status(400).json({
        error: 'Description must be at least 5 characters',
        code: 'INVALID_DESCRIPTION',
        field: 'description'
      });
    }

    const now = clock.now();
    const result = await query(
      `INSERT INTO complaints (user_id, subject, description, status, created_at, updated_at)
       VALUES ($1, $2, $3, 'OPEN', $4, $4)
       RETURNING id, user_id, subject, description, status, created_at, updated_at`,
      [req.user.id, subject, description, now]
    );

    const c = result.rows[0];
    return res.status(201).json({
      complaint: {
        id: c.id,
        userId: c.user_id,
        subject: c.subject,
        description: c.description,
        status: c.status,
        createdAt: c.created_at
      }
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * FR-47: List complaints submitted by the authenticated Player or Court Owner.
 */
router.get('/', requireRole('PLAYER', 'OWNER'), async (req, res, next) => {
  try {
    const result = await query(
      `SELECT id, subject, description, status, created_at, updated_at
       FROM complaints
       WHERE user_id = $1
       ORDER BY created_at DESC, id DESC`,
      [req.user.id]
    );

    const complaints = result.rows.map((c) => ({
      id: c.id,
      subject: c.subject,
      description: c.description,
      status: c.status,
      createdAt: c.created_at,
      updatedAt: c.updated_at
    }));

    return res.status(200).json({ complaints });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
