const { query, withTransaction } = require('../db');
const clock = require('../utils/clock');
const { BookingError } = require('./bookingService');
const { USER_PUBLIC_COLUMNS, serializeUser } = require('../utils/userSerializer');

function roundCurrency(value) {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
}

/**
 * FR-41: List all non-deleted PENDING courts with venue, area, sport, and owner info.
 */
async function listPendingCourts() {
  const res = await query(
    `SELECT
       c.id,
       c.name,
       c.name_ar,
       c.price_per_hour,
       TO_CHAR(c.open_time, 'HH24:MI') AS open_time,
       TO_CHAR(c.close_time, 'HH24:MI') AS close_time,
       c.status,
       c.created_at,
       s.name AS sport_name,
       s.name_ar AS sport_name_ar,
       v.id AS venue_id,
       v.name AS venue_name,
       v.name_ar AS venue_name_ar,
       a.name AS area_name,
       a.name_ar AS area_name_ar,
       u.id AS owner_id,
       u.name AS owner_name,
       u.email AS owner_email
     FROM courts c
     INNER JOIN sports s ON s.id = c.sport_id
     INNER JOIN venues v ON v.id = c.venue_id
     INNER JOIN areas a ON a.id = v.area_id
     INNER JOIN users u ON u.id = v.owner_id
     WHERE c.status = 'PENDING'
       AND c.is_deleted = FALSE
       AND v.is_deleted = FALSE
     ORDER BY c.created_at ASC, c.id ASC`
  );

  return res.rows.map((r) => ({
    id: r.id,
    name: r.name,
    nameAr: r.name_ar || r.name,
    pricePerHour: roundCurrency(r.price_per_hour),
    openTime: r.open_time,
    closeTime: r.close_time,
    status: r.status,
    sportName: r.sport_name,
    sportNameAr: r.sport_name_ar || r.sport_name,
    venueId: r.venue_id,
    venueName: r.venue_name,
    venueNameAr: r.venue_name_ar || r.venue_name,
    areaName: r.area_name,
    areaNameAr: r.area_name_ar || r.area_name,
    ownerName: r.owner_name,
    ownerEmail: r.owner_email,
    createdAt: r.created_at
  }));
}

/**
 * FR-41: Approve or reject (with required reason) a PENDING court.
 * Returns the updated court and owner contact details for email notification.
 */
async function moderateCourt(courtId, decision, reason = null) {
  const parsedId = Number(courtId);
  if (!Number.isSafeInteger(parsedId) || parsedId <= 0) {
    throw new BookingError(400, 'INVALID_COURT_ID', 'Invalid court ID');
  }

  let cleanReason = null;
  if (decision === 'REJECTED') {
    cleanReason = typeof reason === 'string' ? reason.trim() : '';
    if (cleanReason.length < 3) {
      throw new BookingError(400, 'REJECTION_REASON_REQUIRED', 'A rejection reason is required', 'reason');
    }
  }

  const now = clock.now();
  return withTransaction(async (client) => {
    const existingRes = await client.query(
      `SELECT
         c.id, c.name, c.name_ar, c.status,
         v.name AS venue_name, v.name_ar AS venue_name_ar,
         u.name AS owner_name, u.email AS owner_email
       FROM courts c
       INNER JOIN venues v ON v.id = c.venue_id
       INNER JOIN users u ON u.id = v.owner_id
       WHERE c.id = $1 AND c.is_deleted = FALSE AND v.is_deleted = FALSE
       FOR UPDATE OF c`,
      [parsedId]
    );

    if (existingRes.rows.length === 0) {
      throw new BookingError(404, 'COURT_NOT_FOUND', 'Court not found');
    }

    const row = existingRes.rows[0];
    if (row.status !== 'PENDING') {
      throw new BookingError(400, 'COURT_NOT_PENDING', 'Only PENDING courts can be moderated');
    }

    const updatedRes = await client.query(
      `UPDATE courts
       SET status = $1, rejection_reason = $2, updated_at = $3
       WHERE id = $4
       RETURNING id, name, name_ar, status, rejection_reason`,
      [decision, cleanReason, now, parsedId]
    );

    const updated = updatedRes.rows[0];
    return {
      court: {
        id: updated.id,
        name: updated.name,
        nameAr: updated.name_ar || updated.name,
        status: updated.status,
        rejectionReason: updated.rejection_reason || null
      },
      owner: {
        name: row.owner_name,
        email: row.owner_email
      },
      venueName: row.venue_name
    };
  });
}

/**
 * Read-only list of non-deleted users for Support Admin and Super Admin.
 */
async function listUsersReadOnly() {
  const res = await query(
    `SELECT ${USER_PUBLIC_COLUMNS}
     FROM users
     WHERE is_deleted = FALSE
     ORDER BY id ASC`
  );
  return res.rows.map(serializeUser);
}

/**
 * FR-44: Plain platform statistics for Super Admin only.
 */
async function getPlatformStats() {
  const [usersRes, courtsRes, bookingsRes, commissionRes] = await Promise.all([
    query(`SELECT COUNT(*)::int AS count FROM users WHERE is_deleted = FALSE`),
    query(`SELECT COUNT(*)::int AS count FROM courts WHERE is_deleted = FALSE`),
    query(`SELECT COUNT(*)::int AS count FROM bookings`),
    query(
      `SELECT COALESCE(SUM(commission_amount), 0)::numeric(12,2) AS total
       FROM bookings
       WHERE status IN ('CONFIRMED', 'COMPLETED')`
    )
  ]);

  return {
    totalUsers: usersRes.rows[0].count,
    totalCourts: courtsRes.rows[0].count,
    totalBookings: bookingsRes.rows[0].count,
    totalCommissionEarned: roundCurrency(commissionRes.rows[0].total)
  };
}

module.exports = {
  listPendingCourts,
  moderateCourt,
  listUsersReadOnly,
  getPlatformStats
};
