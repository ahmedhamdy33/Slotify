const express = require('express');
const { query } = require('../db');
const clock = require('../utils/clock');
const {
  CAIRO_TZ,
  formatCairoDate,
  addDaysToDateString,
  cairoWallClockToDate,
  parseTimeToMinutes,
  minutesToTimeString
} = require('../utils/cairoTime');

const router = express.Router();

const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const ONE_HOUR_MS = 60 * 60 * 1000;

const COURT_SELECT_FROM_JOIN = `
  SELECT
    c.id,
    c.name,
    c.name_ar,
    c.price_per_hour,
    TO_CHAR(c.open_time, 'HH24:MI') AS open_time,
    TO_CHAR(c.close_time, 'HH24:MI') AS close_time,
    c.status,
    s.id AS sport_id,
    s.slug AS sport_slug,
    s.name AS sport_name,
    s.name_ar AS sport_name_ar,
    v.id AS venue_id,
    v.name AS venue_name,
    v.name_ar AS venue_name_ar,
    v.address AS venue_address,
    a.id AS area_id,
    a.name AS area_name,
    a.name_ar AS area_name_ar,
    a.city AS area_city,
    a.city_ar AS area_city_ar,
    rev.avg_rating,
    COALESCE(rev.review_count, 0) AS review_count
  FROM courts c
  INNER JOIN venues v ON v.id = c.venue_id
  INNER JOIN areas a ON a.id = v.area_id
  INNER JOIN sports s ON s.id = c.sport_id
  LEFT JOIN (
    SELECT
      court_id,
      AVG(rating)::numeric(4,2) AS avg_rating,
      COUNT(*)::int AS review_count
    FROM reviews
    WHERE is_deleted = FALSE
    GROUP BY court_id
  ) rev ON rev.court_id = c.id
`;

/**
 * Serialize a joined court row from PostgreSQL into the public discovery format.
 *
 * @param {object} row
 * @returns {object}
 */
function serializeCourt(row) {
  const reviewCount = Number(row.review_count || 0);
  return {
    id: row.id,
    name: row.name,
    nameAr: row.name_ar || row.name,
    pricePerHour: Number(row.price_per_hour),
    openTime: row.open_time,
    closeTime: row.close_time,
    status: row.status,
    sport: {
      id: row.sport_id,
      slug: row.sport_slug,
      name: row.sport_name,
      nameAr: row.sport_name_ar || row.sport_name
    },
    venue: {
      id: row.venue_id,
      name: row.venue_name,
      nameAr: row.venue_name_ar || row.venue_name,
      address: row.venue_address
    },
    area: {
      id: row.area_id,
      name: row.area_name,
      nameAr: row.area_name_ar || row.area_name,
      city: row.area_city,
      cityAr: row.area_city_ar || row.area_city
    },
    averageRating: reviewCount > 0 ? Number(Number(row.avg_rating).toFixed(2)) : null,
    reviewCount
  };
}

/**
 * Parse a positive integer parameter safely.
 *
 * @param {*} raw
 * @returns {number | null}
 */
function parsePositiveInt(raw) {
  if (raw === undefined || raw === null) return null;
  const str = String(raw).trim();
  if (!/^\d+$/.test(str)) return null;
  const num = Number(str);
  return Number.isSafeInteger(num) && num > 0 ? num : null;
}

/**
 * Parse a non-negative numeric filter parameter.
 *
 * @param {*} raw
 * @returns {{ ok: boolean, value: number | null }}
 */
function parseOptionalNumber(raw) {
  if (raw === undefined || raw === null || String(raw).trim() === '') {
    return { ok: true, value: null };
  }
  const num = Number(String(raw).trim());
  if (!Number.isFinite(num) || num < 0) {
    return { ok: false, value: null };
  }
  return { ok: true, value: num };
}

/**
 * Fetch non-cancelled bookings and closed periods for one or more courts across a date window.
 *
 * @param {number[]} courtIds
 * @param {string} startDate - YYYY-MM-DD in Africa/Cairo
 * @param {number} numDays
 * @returns {Promise<{ bookingsByCourt: Map<number, Array<{ startMs: number, endMs: number }>>, closedByCourt: Map<number, Array<{ startMs: number, endMs: number }>> }>}
 */
async function fetchCourtAvailabilityWindows(courtIds, startDate, numDays) {
  const endDateExclusive = addDaysToDateString(startDate, numDays);
  const windowStartUtc = cairoWallClockToDate(startDate, 0);
  const windowEndUtc = cairoWallClockToDate(endDateExclusive, 0);

  const [bookingsRes, closedRes] = await Promise.all([
    query(
      `SELECT court_id, start_at, end_at
       FROM bookings
       WHERE court_id = ANY($1::int[])
         AND status <> 'CANCELLED'
         AND start_at < $3
         AND end_at > $2`,
      [courtIds, windowStartUtc, windowEndUtc]
    ),
    query(
      `SELECT court_id, start_at, end_at
       FROM closed_periods
       WHERE court_id = ANY($1::int[])
         AND start_at < $3
         AND end_at > $2`,
      [courtIds, windowStartUtc, windowEndUtc]
    )
  ]);

  const bookingsByCourt = new Map();
  for (const b of bookingsRes.rows) {
    if (!bookingsByCourt.has(b.court_id)) bookingsByCourt.set(b.court_id, []);
    bookingsByCourt.get(b.court_id).push({
      startMs: new Date(b.start_at).getTime(),
      endMs: new Date(b.end_at).getTime()
    });
  }

  const closedByCourt = new Map();
  for (const cp of closedRes.rows) {
    if (!closedByCourt.has(cp.court_id)) closedByCourt.set(cp.court_id, []);
    closedByCourt.get(cp.court_id).push({
      startMs: new Date(cp.start_at).getTime(),
      endMs: new Date(cp.end_at).getTime()
    });
  }

  return { bookingsByCourt, closedByCourt };
}

/**
 * Compute 30-minute slots (AVAILABLE, BOOKED, CLOSED) for a single court on a single Cairo date.
 *
 * @param {object} opts
 * @param {string} opts.openTime
 * @param {string} opts.closeTime
 * @param {string} opts.dateStr
 * @param {Array<{ startMs: number, endMs: number }>} opts.bookingRanges
 * @param {Array<{ startMs: number, endMs: number }>} opts.closedRanges
 * @param {number} opts.minBookableMs
 * @param {number} opts.maxBookableMs
 * @returns {Array<object>}
 */
function computeDaySlotsForCourt({
  openTime,
  closeTime,
  dateStr,
  bookingRanges,
  closedRanges,
  minBookableMs,
  maxBookableMs
}) {
  const openMin = parseTimeToMinutes(openTime);
  const closeMin = parseTimeToMinutes(closeTime);
  const slots = [];

  for (let min = openMin; min < closeMin; min += 30) {
    const slotEndMin = min + 30;
    const slotStart = cairoWallClockToDate(dateStr, min);
    const slotEnd = cairoWallClockToDate(dateStr, Math.min(slotEndMin, 1440));
    const sMs = slotStart.getTime();
    const eMs = slotEnd.getTime();

    let status = 'AVAILABLE';
    if (slotEndMin > closeMin) {
      status = 'CLOSED';
    } else if (bookingRanges.some((b) => b.startMs < eMs && b.endMs > sMs)) {
      status = 'BOOKED';
    } else if (closedRanges.some((cp) => cp.startMs < eMs && cp.endMs > sMs)) {
      status = 'CLOSED';
    }

    const bookable =
      status === 'AVAILABLE' && sMs >= minBookableMs && sMs < maxBookableMs;

    slots.push({
      startTime: minutesToTimeString(min),
      endTime: minutesToTimeString(slotEndMin),
      startAt: slotStart.toISOString(),
      endAt: slotEnd.toISOString(),
      status,
      bookable
    });
  }

  return slots;
}

/**
 * FR-08, FR-09, FR-13, FR-32, BR-8, FR-39, BR-11:
 * Search APPROVED, non-deleted courts with combinable filters:
 * sport (id or slug), area (id or name), minPrice, maxPrice, minRating, date (YYYY-MM-DD).
 */
router.get('/', async (req, res, next) => {
  try {
    const sportRaw = req.query.sport ?? req.query.sportId ?? req.query.sport_id;
    const areaRaw = req.query.area ?? req.query.areaId ?? req.query.area_id;
    const dateRaw = req.query.date;
    const minPriceParsed = parseOptionalNumber(req.query.minPrice ?? req.query.min_price);
    const maxPriceParsed = parseOptionalNumber(req.query.maxPrice ?? req.query.max_price);
    const minRatingParsed = parseOptionalNumber(req.query.minRating ?? req.query.min_rating);

    if (!minPriceParsed.ok) {
      return res.status(400).json({
        error: 'Minimum price must be a non-negative number',
        code: 'INVALID_MIN_PRICE',
        field: 'minPrice'
      });
    }
    if (!maxPriceParsed.ok) {
      return res.status(400).json({
        error: 'Maximum price must be a non-negative number',
        code: 'INVALID_MAX_PRICE',
        field: 'maxPrice'
      });
    }
    if (
      minPriceParsed.value !== null &&
      maxPriceParsed.value !== null &&
      minPriceParsed.value > maxPriceParsed.value
    ) {
      return res.status(400).json({
        error: 'Minimum price cannot exceed maximum price',
        code: 'INVALID_PRICE_RANGE',
        field: 'minPrice'
      });
    }
    if (!minRatingParsed.ok || (minRatingParsed.value !== null && minRatingParsed.value > 5)) {
      return res.status(400).json({
        error: 'Minimum rating must be between 0 and 5',
        code: 'INVALID_MIN_RATING',
        field: 'minRating'
      });
    }

    let dateFilter = null;
    if (dateRaw !== undefined && String(dateRaw).trim() !== '') {
      dateFilter = String(dateRaw).trim();
      if (!isValidCalendarDate(dateFilter)) {
        return res.status(400).json({
          error: 'Date must be a valid YYYY-MM-DD date',
          code: 'INVALID_DATE',
          field: 'date'
        });
      }
    }

    const conditions = [
      `c.status = 'APPROVED'`,
      `c.is_deleted = FALSE`,
      `v.is_deleted = FALSE`
    ];
    const params = [];

    if (sportRaw !== undefined && String(sportRaw).trim() !== '' && String(sportRaw).toLowerCase() !== 'all') {
      const sportStr = String(sportRaw).trim();
      if (/^\d+$/.test(sportStr)) {
        params.push(Number(sportStr));
        conditions.push(`c.sport_id = $${params.length}`);
      } else {
        params.push(sportStr.toLowerCase());
        conditions.push(`LOWER(s.slug) = $${params.length}`);
      }
    }

    if (areaRaw !== undefined && String(areaRaw).trim() !== '' && String(areaRaw).toLowerCase() !== 'all') {
      const areaStr = String(areaRaw).trim();
      if (/^\d+$/.test(areaStr)) {
        params.push(Number(areaStr));
        conditions.push(`v.area_id = $${params.length}`);
      } else {
        params.push(areaStr.toLowerCase());
        conditions.push(`LOWER(a.name) = $${params.length}`);
      }
    }

    if (minPriceParsed.value !== null) {
      params.push(minPriceParsed.value);
      conditions.push(`c.price_per_hour >= $${params.length}`);
    }

    if (maxPriceParsed.value !== null) {
      params.push(maxPriceParsed.value);
      conditions.push(`c.price_per_hour <= $${params.length}`);
    }

    if (minRatingParsed.value !== null && minRatingParsed.value > 0) {
      params.push(minRatingParsed.value);
      conditions.push(`COALESCE(rev.avg_rating, 0) >= $${params.length}`);
    }

    const sql = `
      ${COURT_SELECT_FROM_JOIN}
      WHERE ${conditions.join(' AND ')}
      ORDER BY c.id ASC
    `;

    const result = await query(sql, params);
    let rows = result.rows;

    if (dateFilter && rows.length > 0) {
      const now = clock.now();
      const todayCairo = formatCairoDate(now);
      const minBookableMs = now.getTime() + ONE_HOUR_MS;
      const maxBookableDate = addDaysToDateString(todayCairo, 7);
      const maxBookableMs = cairoWallClockToDate(maxBookableDate, 1440).getTime();

      const courtIds = rows.map((r) => r.id);
      const { bookingsByCourt, closedByCourt } = await fetchCourtAvailabilityWindows(
        courtIds,
        dateFilter,
        1
      );

      rows = rows.filter((row) => {
        const slots = computeDaySlotsForCourt({
          openTime: row.open_time,
          closeTime: row.close_time,
          dateStr: dateFilter,
          bookingRanges: bookingsByCourt.get(row.id) || [],
          closedRanges: closedByCourt.get(row.id) || [],
          minBookableMs,
          maxBookableMs
        });
        return slots.some((slot) => slot.status === 'AVAILABLE');
      });
    }

    const courts = rows.map(serializeCourt);

    return res.status(200).json({ courts });
  } catch (err) {
    return next(err);
  }
});

/**
 * Fetch a single public APPROVED, non-deleted court row by ID.
 *
 * @param {number} courtId
 * @returns {Promise<object | null>}
 */
async function findApprovedCourtById(courtId) {
  const result = await query(
    `${COURT_SELECT_FROM_JOIN}
     WHERE c.id = $1
       AND c.status = 'APPROVED'
       AND c.is_deleted = FALSE
       AND v.is_deleted = FALSE
     LIMIT 1`,
    [courtId]
  );
  return result.rows[0] || null;
}

/**
 * FR-11, FR-12, FR-13: Get public court details including average rating and recent reviews.
 */
router.get('/:id', async (req, res, next) => {
  try {
    const courtId = parsePositiveInt(req.params.id);
    if (!courtId) {
      return res.status(400).json({
        error: 'Invalid court ID',
        code: 'INVALID_COURT_ID'
      });
    }

    const row = await findApprovedCourtById(courtId);
    if (!row) {
      return res.status(404).json({
        error: 'Court not found',
        code: 'COURT_NOT_FOUND'
      });
    }

    const reviewsRes = await query(
      `SELECT
         r.id,
         r.rating,
         r.comment,
         r.created_at,
         u.name AS player_name
       FROM reviews r
       INNER JOIN users u ON u.id = r.player_id
       WHERE r.court_id = $1 AND r.is_deleted = FALSE
       ORDER BY r.created_at DESC, r.id DESC
       LIMIT 20`,
      [courtId]
    );

    const reviews = reviewsRes.rows.map((r) => ({
      id: r.id,
      rating: Number(r.rating),
      comment: r.comment || '',
      playerName: r.player_name,
      createdAt: r.created_at
    }));

    return res.status(200).json({
      court: {
        ...serializeCourt(row),
        reviews
      }
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * Validate a YYYY-MM-DD calendar string represents a real calendar date.
 *
 * @param {string} dateStr
 * @returns {boolean}
 */
function isValidCalendarDate(dateStr) {
  if (typeof dateStr !== 'string' || !DATE_REGEX.test(dateStr)) return false;
  const [y, m, d] = dateStr.split('-').map(Number);
  const check = new Date(Date.UTC(y, m - 1, d));
  return check.getUTCFullYear() === y && check.getUTCMonth() === m - 1 && check.getUTCDate() === d;
}

/**
 * FR-10: Get 7-day 30-minute availability grid (AVAILABLE, BOOKED, CLOSED)
 * respecting court opening/closing hours, active bookings, and closed periods.
 */
router.get('/:id/availability', async (req, res, next) => {
  try {
    const courtId = parsePositiveInt(req.params.id);
    if (!courtId) {
      return res.status(400).json({
        error: 'Invalid court ID',
        code: 'INVALID_COURT_ID'
      });
    }

    const now = clock.now();
    const todayCairo = formatCairoDate(now);
    const startDate = req.query.date ? String(req.query.date).trim() : todayCairo;

    if (!isValidCalendarDate(startDate)) {
      return res.status(400).json({
        error: 'Date must be a valid YYYY-MM-DD date',
        code: 'INVALID_DATE',
        field: 'date'
      });
    }

    const court = await findApprovedCourtById(courtId);
    if (!court) {
      return res.status(404).json({
        error: 'Court not found',
        code: 'COURT_NOT_FOUND'
      });
    }

    const numDays = 7;
    const { bookingsByCourt, closedByCourt } = await fetchCourtAvailabilityWindows(
      [courtId],
      startDate,
      numDays
    );
    const bookingRanges = bookingsByCourt.get(courtId) || [];
    const closedRanges = closedByCourt.get(courtId) || [];

    const minBookableMs = now.getTime() + ONE_HOUR_MS;
    const maxBookableDate = addDaysToDateString(todayCairo, 7);
    const maxBookableMs = cairoWallClockToDate(maxBookableDate, 1440).getTime();

    const days = [];
    for (let dayOffset = 0; dayOffset < numDays; dayOffset += 1) {
      const dateStr = addDaysToDateString(startDate, dayOffset);
      const slots = computeDaySlotsForCourt({
        openTime: court.open_time,
        closeTime: court.close_time,
        dateStr,
        bookingRanges,
        closedRanges,
        minBookableMs,
        maxBookableMs
      });

      days.push({
        date: dateStr,
        slots
      });
    }

    return res.status(200).json({
      courtId: court.id,
      timezone: CAIRO_TZ,
      openTime: court.open_time,
      closeTime: court.close_time,
      startDate,
      date: days[0].date,
      slots: days[0].slots,
      days
    });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
