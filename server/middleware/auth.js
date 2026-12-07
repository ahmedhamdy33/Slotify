const { query } = require('../db');
const clock = require('../utils/clock');
const { SESSION_COOKIE_NAME, verifySessionToken } = require('../services/sessionService');
const { USER_PUBLIC_COLUMNS, serializeUser } = require('../utils/userSerializer');

/**
 * Middleware that reads the session cookie, verifies it, and loads the live user
 * from PostgreSQL into req.user (or null if unauthenticated / inactive / deleted).
 */
async function attachUser(req, _res, next) {
  try {
    req.user = null;
    const token = req.cookies && req.cookies[SESSION_COOKIE_NAME];
    if (!token) return next();

    const payload = verifySessionToken(token, clock.now().getTime());
    if (!payload) return next();

    const result = await query(
      `SELECT ${USER_PUBLIC_COLUMNS} FROM users WHERE id = $1`,
      [payload.userId]
    );
    const user = result.rows[0];
    if (!user || user.is_deleted || !user.is_verified || !user.is_active) {
      return next();
    }

    req.user = serializeUser(user);
    return next();
  } catch (err) {
    return next(err);
  }
}

/**
 * Require an authenticated, active user (HTTP 401 otherwise).
 */
function requireAuth(req, res, next) {
  if (!req.user) {
    return res.status(401).json({
      error: 'Authentication required',
      code: 'AUTH_REQUIRED'
    });
  }
  return next();
}

/**
 * FR-44 / NFR-07: Enforce allowed user roles on protected routes (HTTP 403 on wrong role).
 *
 * @param {...('PLAYER'|'OWNER'|'ADMIN')} allowedRoles
 */
function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({
        error: 'Authentication required',
        code: 'AUTH_REQUIRED'
      });
    }
    if (!allowedRoles.includes(req.user.role)) {
      return res.status(403).json({
        error: 'You do not have permission to perform this action',
        code: 'FORBIDDEN'
      });
    }
    return next();
  };
}

/**
 * FR-46: Enforce allowed admin sub-roles (SUPER_ADMIN, SUPPORT_ADMIN, MODERATOR).
 *
 * @param {...('SUPER_ADMIN'|'SUPPORT_ADMIN'|'MODERATOR')} allowedAdminTypes
 */
function requireAdminType(...allowedAdminTypes) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({
        error: 'Authentication required',
        code: 'AUTH_REQUIRED'
      });
    }
    if (req.user.role !== 'ADMIN' || !allowedAdminTypes.includes(req.user.adminType)) {
      return res.status(403).json({
        error: 'Admin privileges required for this action',
        code: 'FORBIDDEN'
      });
    }
    return next();
  };
}

module.exports = {
  attachUser,
  requireAuth,
  requireRole,
  requireAdminType
};
