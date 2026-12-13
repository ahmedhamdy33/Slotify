const express = require('express');
const { requireAdminType } = require('../middleware/auth');
const emailService = require('../services/emailService');
const { BookingError } = require('../services/bookingService');
const adminService = require('../services/adminService');

const router = express.Router();

function handleAdminError(err, res, next) {
  if (err instanceof BookingError) {
    return res.status(err.status).json({
      error: err.message,
      code: err.code,
      field: err.field || undefined
    });
  }
  return next(err);
}

/**
 * FR-41: Moderator and Super Admin — list PENDING courts.
 */
router.get(
  '/courts/pending',
  requireAdminType('MODERATOR', 'SUPER_ADMIN'),
  async (_req, res, next) => {
    try {
      const courts = await adminService.listPendingCourts();
      return res.status(200).json({ courts });
    } catch (err) {
      return handleAdminError(err, res, next);
    }
  }
);

/**
 * FR-41: Moderator and Super Admin — approve a PENDING court and notify owner.
 */
router.post(
  '/courts/:id/approve',
  requireAdminType('MODERATOR', 'SUPER_ADMIN'),
  async (req, res, next) => {
    try {
      const result = await adminService.moderateCourt(req.params.id, 'APPROVED');

      try {
        await emailService.sendCourtModerationEmail({
          to: result.owner.email,
          name: result.owner.name,
          courtName: result.court.name,
          venueName: result.venueName,
          decision: 'APPROVED'
        });
      } catch (mailErr) {
        console.error('Failed to send court approval email:', mailErr.message);
      }

      return res.status(200).json({ court: result.court });
    } catch (err) {
      return handleAdminError(err, res, next);
    }
  }
);

/**
 * FR-41: Moderator and Super Admin — reject a PENDING court with a reason and notify owner.
 */
router.post(
  '/courts/:id/reject',
  requireAdminType('MODERATOR', 'SUPER_ADMIN'),
  async (req, res, next) => {
    try {
      const result = await adminService.moderateCourt(
        req.params.id,
        'REJECTED',
        req.body?.reason
      );

      try {
        await emailService.sendCourtModerationEmail({
          to: result.owner.email,
          name: result.owner.name,
          courtName: result.court.name,
          venueName: result.venueName,
          decision: 'REJECTED',
          reason: result.court.rejectionReason
        });
      } catch (mailErr) {
        console.error('Failed to send court rejection email:', mailErr.message);
      }

      return res.status(200).json({ court: result.court });
    } catch (err) {
      return handleAdminError(err, res, next);
    }
  }
);

/**
 * Support Admin and Super Admin — read-only user directory.
 */
router.get(
  '/users',
  requireAdminType('SUPPORT_ADMIN', 'SUPER_ADMIN'),
  async (_req, res, next) => {
    try {
      const users = await adminService.listUsersReadOnly();
      return res.status(200).json({ users });
    } catch (err) {
      return handleAdminError(err, res, next);
    }
  }
);

/**
 * FR-44: Super Admin only — plain platform statistics (no charts).
 */
router.get(
  '/stats',
  requireAdminType('SUPER_ADMIN'),
  async (_req, res, next) => {
    try {
      const stats = await adminService.getPlatformStats();
      return res.status(200).json({ stats });
    } catch (err) {
      return handleAdminError(err, res, next);
    }
  }
);

module.exports = router;
