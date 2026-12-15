const crypto = require('crypto');
const { query, withTransaction } = require('../db');
const clock = require('../utils/clock');
const { isValidEgyptianMobile } = require('../utils/validation');
const {
  getCairoParts,
  formatCairoDate,
  cairoWallClockToDate,
  addDaysToDateString,
  parseTimeToMinutes,
  minutesToTimeString
} = require('../utils/cairoTime');
const {
  BookingError,
  calculateQuoteAmounts,
  resolveBookingWindow,
  completeFinishedBookings
} = require('./bookingService');

const TIME_HHMM_REGEX = /^([01]\d|2[0-3]):([0-5]\d)$/;
const END_TIME_REGEX = /^(?:([01]\d|2[0-3]):([0-5]\d)|24:00)$/;
const NO_SHOW_FINE_EGP = 50;

function roundCurrency(value) {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
}

/**
 * Load a non-deleted venue and verify ownership (404 if missing, 403 if different owner).
 */
async function requireOwnedVenue(executor, venueId, ownerId) {
  const res = await executor.query(
    `SELECT id, owner_id, area_id, name, name_ar, address
     FROM venues
     WHERE id = $1 AND is_deleted = FALSE
     LIMIT 1`,
    [venueId]
  );
  if (res.rows.length === 0) {
    throw new BookingError(404, 'VENUE_NOT_FOUND', 'Venue not found');
  }
  const venue = res.rows[0];
  if (venue.owner_id !== ownerId) {
    throw new BookingError(403, 'FORBIDDEN', 'You do not own this venue');
  }
  return venue;
}

/**
 * Load a non-deleted court and verify its venue belongs to the requesting owner.
 */
async function requireOwnedCourt(executor, courtId, ownerId) {
  const res = await executor.query(
    `SELECT
       c.id,
       c.venue_id,
       c.sport_id,
       c.name,
       c.name_ar,
       c.price_per_hour,
       TO_CHAR(c.open_time, 'HH24:MI') AS open_time,
       TO_CHAR(c.close_time, 'HH24:MI') AS close_time,
       c.status,
       c.rejection_reason,
       v.owner_id,
       v.name AS venue_name,
       v.name_ar AS venue_name_ar
     FROM courts c
     INNER JOIN venues v ON v.id = c.venue_id
     WHERE c.id = $1 AND c.is_deleted = FALSE AND v.is_deleted = FALSE
     LIMIT 1`,
    [courtId]
  );
  if (res.rows.length === 0) {
    throw new BookingError(404, 'COURT_NOT_FOUND', 'Court not found');
  }
  const court = res.rows[0];
  if (court.owner_id !== ownerId) {
    throw new BookingError(403, 'FORBIDDEN', 'You do not own this court');
  }
  return court;
}

/**
 * FR-31: List all non-deleted venues and courts belonging to the Court Owner.
 */
async function listOwnerVenuesAndCourts(ownerId) {
  const venuesRes = await query(
    `SELECT
       v.id, v.name, v.name_ar, v.address, v.area_id, v.created_at,
       a.name AS area_name, a.name_ar AS area_name_ar, a.city AS area_city, a.city_ar AS area_city_ar
     FROM venues v
     INNER JOIN areas a ON a.id = v.area_id
     WHERE v.owner_id = $1 AND v.is_deleted = FALSE
     ORDER BY v.id ASC`,
    [ownerId]
  );

  const courtsRes = await query(
    `SELECT
       c.id, c.venue_id, c.sport_id, c.name, c.name_ar, c.price_per_hour,
       TO_CHAR(c.open_time, 'HH24:MI') AS open_time,
       TO_CHAR(c.close_time, 'HH24:MI') AS close_time,
       c.status, c.rejection_reason, c.created_at,
       s.slug AS sport_slug, s.name AS sport_name, s.name_ar AS sport_name_ar
     FROM courts c
     INNER JOIN venues v ON v.id = c.venue_id
     INNER JOIN sports s ON s.id = c.sport_id
     WHERE v.owner_id = $1 AND v.is_deleted = FALSE AND c.is_deleted = FALSE
     ORDER BY c.id ASC`,
    [ownerId]
  );

  const courtsByVenue = new Map();
  for (const c of courtsRes.rows) {
    const list = courtsByVenue.get(c.venue_id) || [];
    list.push({
      id: c.id,
      venueId: c.venue_id,
      sportId: c.sport_id,
      sportSlug: c.sport_slug,
      sportName: c.sport_name,
      sportNameAr: c.sport_name_ar || c.sport_name,
      name: c.name,
      nameAr: c.name_ar || c.name,
      pricePerHour: roundCurrency(c.price_per_hour),
      openTime: c.open_time,
      closeTime: c.close_time,
      status: c.status,
      rejectionReason: c.rejection_reason || null,
      createdAt: c.created_at
    });
    courtsByVenue.set(c.venue_id, list);
  }

  return venuesRes.rows.map((v) => ({
    id: v.id,
    name: v.name,
    nameAr: v.name_ar || v.name,
    address: v.address,
    areaId: v.area_id,
    areaName: v.area_name,
    areaNameAr: v.area_name_ar || v.area_name,
    city: v.area_city,
    cityAr: v.area_city_ar || v.area_city,
    courts: courtsByVenue.get(v.id) || []
  }));
}

/**
 * FR-31: Create a new venue for the authenticated Court Owner.
 */
async function createVenue(ownerId, { name, nameAr, areaId, address }) {
  const cleanName = typeof name === 'string' ? name.trim() : '';
  const cleanAddress = typeof address === 'string' ? address.trim() : '';
  const parsedAreaId = Number(areaId);

  if (cleanName.length < 2 || cleanName.length > 150) {
    throw new BookingError(400, 'INVALID_NAME', 'Venue name must be between 2 and 150 characters', 'name');
  }
  if (!Number.isSafeInteger(parsedAreaId) || parsedAreaId <= 0) {
    throw new BookingError(400, 'INVALID_AREA', 'Valid areaId is required', 'areaId');
  }
  if (cleanAddress.length < 4) {
    throw new BookingError(400, 'INVALID_ADDRESS', 'Venue address is required', 'address');
  }

  const areaCheck = await query(`SELECT id FROM areas WHERE id = $1 LIMIT 1`, [parsedAreaId]);
  if (areaCheck.rows.length === 0) {
    throw new BookingError(404, 'AREA_NOT_FOUND', 'Selected area was not found', 'areaId');
  }

  const res = await query(
    `INSERT INTO venues (owner_id, area_id, name, name_ar, address)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING id, owner_id, area_id, name, name_ar, address, created_at`,
    [ownerId, parsedAreaId, cleanName, nameAr ? String(nameAr).trim() : null, cleanAddress]
  );

  const row = res.rows[0];
  return {
    id: row.id,
    areaId: row.area_id,
    name: row.name,
    nameAr: row.name_ar || row.name,
    address: row.address,
    courts: []
  };
}

/**
 * FR-32, BR-8: Add a new court to an owned venue. Always starts with status = PENDING.
 */
async function createCourt(ownerId, { venueId, sportId, name, nameAr, pricePerHour, openTime, closeTime }) {
  const parsedVenueId = Number(venueId);
  const parsedSportId = Number(sportId);
  const cleanName = typeof name === 'string' ? name.trim() : '';
  const rate = Number(pricePerHour);
  const openStr = String(openTime || '').trim();
  const closeStr = String(closeTime || '').trim();

  if (!Number.isSafeInteger(parsedVenueId) || parsedVenueId <= 0) {
    throw new BookingError(400, 'INVALID_VENUE', 'Valid venueId is required', 'venueId');
  }
  if (!Number.isSafeInteger(parsedSportId) || parsedSportId <= 0) {
    throw new BookingError(400, 'INVALID_SPORT', 'Valid sportId is required', 'sportId');
  }
  if (cleanName.length < 2 || cleanName.length > 150) {
    throw new BookingError(400, 'INVALID_NAME', 'Court name must be between 2 and 150 characters', 'name');
  }
  if (!Number.isFinite(rate) || rate <= 0) {
    throw new BookingError(400, 'INVALID_PRICE', 'Price per hour must be greater than 0', 'pricePerHour');
  }
  if (!TIME_HHMM_REGEX.test(openStr) || !END_TIME_REGEX.test(closeStr)) {
    throw new BookingError(400, 'INVALID_HOURS', 'Opening and closing times must be in HH:MM format');
  }
  if (parseTimeToMinutes(closeStr) <= parseTimeToMinutes(openStr)) {
    throw new BookingError(400, 'INVALID_HOURS', 'Closing time must be after opening time', 'closeTime');
  }

  await requireOwnedVenue({ query }, parsedVenueId, ownerId);

  const sportRes = await query(`SELECT id, slug, name, name_ar FROM sports WHERE id = $1 LIMIT 1`, [parsedSportId]);
  if (sportRes.rows.length === 0) {
    throw new BookingError(404, 'SPORT_NOT_FOUND', 'Sport not found', 'sportId');
  }
  const sport = sportRes.rows[0];

  const insertRes = await query(
    `INSERT INTO courts (venue_id, sport_id, name, name_ar, price_per_hour, open_time, close_time, status)
     VALUES ($1, $2, $3, $4, $5, $6, $7, 'PENDING')
     RETURNING id, venue_id, sport_id, name, name_ar, price_per_hour,
               TO_CHAR(open_time, 'HH24:MI') AS open_time,
               TO_CHAR(close_time, 'HH24:MI') AS close_time,
               status, created_at`,
    [parsedVenueId, parsedSportId, cleanName, nameAr ? String(nameAr).trim() : null, roundCurrency(rate), openStr, closeStr]
  );

  const c = insertRes.rows[0];
  return {
    id: c.id,
    venueId: c.venue_id,
    sportId: c.sport_id,
    sportSlug: sport.slug,
    sportName: sport.name,
    sportNameAr: sport.name_ar || sport.name,
    name: c.name,
    nameAr: c.name_ar || c.name,
    pricePerHour: roundCurrency(c.price_per_hour),
    openTime: c.open_time,
    closeTime: c.close_time,
    status: c.status,
    rejectionReason: null
  };
}

/**
 * FR-33: Update price and operating hours on an owned court.
 * Existing bookings keep their snapshotted price_per_hour / total_price.
 */
async function updateCourt(ownerId, courtId, { name, pricePerHour, openTime, closeTime }) {
  const parsedCourtId = Number(courtId);
  if (!Number.isSafeInteger(parsedCourtId) || parsedCourtId <= 0) {
    throw new BookingError(400, 'INVALID_COURT_ID', 'Invalid court ID');
  }

  const existing = await requireOwnedCourt({ query }, parsedCourtId, ownerId);

  const nextName = name !== undefined ? String(name).trim() : existing.name;
  const nextPrice = pricePerHour !== undefined ? Number(pricePerHour) : Number(existing.price_per_hour);
  const nextOpen = openTime !== undefined ? String(openTime).trim() : existing.open_time;
  const nextClose = closeTime !== undefined ? String(closeTime).trim() : existing.close_time;

  if (nextName.length < 2 || nextName.length > 150) {
    throw new BookingError(400, 'INVALID_NAME', 'Court name must be between 2 and 150 characters', 'name');
  }
  if (!Number.isFinite(nextPrice) || nextPrice <= 0) {
    throw new BookingError(400, 'INVALID_PRICE', 'Price per hour must be greater than 0', 'pricePerHour');
  }
  if (!TIME_HHMM_REGEX.test(nextOpen) || !END_TIME_REGEX.test(nextClose)) {
    throw new BookingError(400, 'INVALID_HOURS', 'Opening and closing times must be in HH:MM format');
  }
  if (parseTimeToMinutes(nextClose) <= parseTimeToMinutes(nextOpen)) {
    throw new BookingError(400, 'INVALID_HOURS', 'Closing time must be after opening time', 'closeTime');
  }

  const updated = await query(
    `UPDATE courts
     SET name = $1, price_per_hour = $2, open_time = $3, close_time = $4, updated_at = $5
     WHERE id = $6
     RETURNING id, venue_id, sport_id, name, name_ar, price_per_hour,
               TO_CHAR(open_time, 'HH24:MI') AS open_time,
               TO_CHAR(close_time, 'HH24:MI') AS close_time,
               status, rejection_reason`,
    [nextName, roundCurrency(nextPrice), nextOpen, nextClose, clock.now(), parsedCourtId]
  );

  const c = updated.rows[0];
  return {
    id: c.id,
    venueId: c.venue_id,
    sportId: c.sport_id,
    name: c.name,
    nameAr: c.name_ar || c.name,
    pricePerHour: roundCurrency(c.price_per_hour),
    openTime: c.open_time,
    closeTime: c.close_time,
    status: c.status,
    rejectionReason: c.rejection_reason || null
  };
}

/**
 * FR-39, BR-11: Soft-delete a court only when there are NO future CONFIRMED bookings.
 * Past bookings and reviews are preserved.
 */
async function softDeleteCourt(ownerId, courtId) {
  const parsedCourtId = Number(courtId);
  if (!Number.isSafeInteger(parsedCourtId) || parsedCourtId <= 0) {
    throw new BookingError(400, 'INVALID_COURT_ID', 'Invalid court ID');
  }

  const now = clock.now();
  return withTransaction(async (client) => {
    await requireOwnedCourt(client, parsedCourtId, ownerId);

    const futureRes = await client.query(
      `SELECT 1 FROM bookings
       WHERE court_id = $1 AND status = 'CONFIRMED' AND end_at > $2
       LIMIT 1`,
      [parsedCourtId, now]
    );
    if (futureRes.rows.length > 0) {
      throw new BookingError(
        409,
        'COURT_HAS_FUTURE_BOOKINGS',
        'Cannot delete court while it has upcoming confirmed bookings'
      );
    }

    await client.query(
      `UPDATE courts SET is_deleted = TRUE, updated_at = $1 WHERE id = $2`,
      [now, parsedCourtId]
    );

    return { id: parsedCourtId, isDeleted: true };
  });
}

/**
 * FR-34: List closed periods for all courts owned by the Court Owner.
 */
async function listOwnerClosedPeriods(ownerId) {
  const res = await query(
    `SELECT
       cp.id, cp.court_id, cp.start_at, cp.end_at, cp.reason,
       c.name AS court_name, c.name_ar AS court_name_ar
     FROM closed_periods cp
     INNER JOIN courts c ON c.id = cp.court_id
     INNER JOIN venues v ON v.id = c.venue_id
     WHERE v.owner_id = $1 AND v.is_deleted = FALSE AND c.is_deleted = FALSE
     ORDER BY cp.start_at DESC`,
    [ownerId]
  );

  return res.rows.map((r) => ({
    id: r.id,
    courtId: r.court_id,
    courtName: r.court_name,
    courtNameAr: r.court_name_ar || r.court_name,
    startAt: new Date(r.start_at).toISOString(),
    endAt: new Date(r.end_at).toISOString(),
    date: formatCairoDate(new Date(r.start_at)),
    reason: r.reason || ''
  }));
}

/**
 * FR-34: Create a closed period (holiday or maintenance).
 * Cannot overlap any CONFIRMED booking on that court.
 */
async function createClosedPeriod(ownerId, courtId, { startAt, endAt, date, startTime, endTime, reason }) {
  const parsedCourtId = Number(courtId);
  if (!Number.isSafeInteger(parsedCourtId) || parsedCourtId <= 0) {
    throw new BookingError(400, 'INVALID_COURT_ID', 'Invalid court ID');
  }

  let startDate;
  let endDate;
  if (startAt && endAt) {
    startDate = new Date(startAt);
    endDate = new Date(endAt);
  } else if (date && startTime && endTime) {
    startDate = cairoWallClockToDate(String(date).trim(), parseTimeToMinutes(startTime));
    const endMin = String(endTime).trim() === '24:00' ? 1440 : parseTimeToMinutes(endTime);
    endDate = cairoWallClockToDate(String(date).trim(), endMin);
  } else {
    throw new BookingError(400, 'INVALID_TIME_RANGE', 'Start and end time are required');
  }

  if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime()) || endDate <= startDate) {
    throw new BookingError(400, 'INVALID_TIME_RANGE', 'Closed period end time must be after start time');
  }

  return withTransaction(async (client) => {
    const court = await requireOwnedCourt(client, parsedCourtId, ownerId);

    const overlapRes = await client.query(
      `SELECT 1 FROM bookings
       WHERE court_id = $1 AND status = 'CONFIRMED' AND start_at < $3 AND end_at > $2
       LIMIT 1`,
      [parsedCourtId, startDate, endDate]
    );
    if (overlapRes.rows.length > 0) {
      throw new BookingError(
        409,
        'OVERLAPS_CONFIRMED_BOOKING',
        'Closed period cannot overlap an existing confirmed booking'
      );
    }

    const insertRes = await client.query(
      `INSERT INTO closed_periods (court_id, start_at, end_at, reason)
       VALUES ($1, $2, $3, $4)
       RETURNING id, court_id, start_at, end_at, reason`,
      [parsedCourtId, startDate, endDate, reason ? String(reason).trim() : null]
    );

    const row = insertRes.rows[0];
    return {
      id: row.id,
      courtId: row.court_id,
      courtName: court.name,
      courtNameAr: court.name_ar || court.name,
      startAt: new Date(row.start_at).toISOString(),
      endAt: new Date(row.end_at).toISOString(),
      date: formatCairoDate(new Date(row.start_at)),
      reason: row.reason || ''
    };
  });
}

/**
 * FR-34: Delete a closed period belonging to the owner's court.
 */
async function deleteClosedPeriod(ownerId, periodId) {
  const parsedId = Number(periodId);
  if (!Number.isSafeInteger(parsedId) || parsedId <= 0) {
    throw new BookingError(400, 'INVALID_PERIOD_ID', 'Invalid closed period ID');
  }

  const res = await query(
    `SELECT cp.id, v.owner_id
     FROM closed_periods cp
     INNER JOIN courts c ON c.id = cp.court_id
     INNER JOIN venues v ON v.id = c.venue_id
     WHERE cp.id = $1
     LIMIT 1`,
    [parsedId]
  );
  if (res.rows.length === 0) {
    throw new BookingError(404, 'PERIOD_NOT_FOUND', 'Closed period not found');
  }
  if (res.rows[0].owner_id !== ownerId) {
    throw new BookingError(403, 'FORBIDDEN', 'You do not own this court');
  }

  await query(`DELETE FROM closed_periods WHERE id = $1`, [parsedId]);
  return { id: parsedId, deleted: true };
}

/**
 * FR-35: Create a manual booking for walk-in or phone customers (no player account).
 * Blocks the slot like any other CONFIRMED booking.
 */
async function createManualBooking(ownerId, payload) {
  const parsedCourtId = Number(payload.courtId ?? payload.court_id);
  const customerName = typeof payload.customerName === 'string' ? payload.customerName.trim() : '';
  const customerPhone = typeof payload.customerPhone === 'string' ? payload.customerPhone.trim() : '';

  if (!Number.isSafeInteger(parsedCourtId) || parsedCourtId <= 0) {
    throw new BookingError(400, 'INVALID_COURT_ID', 'Valid courtId is required', 'courtId');
  }
  if (customerName.length < 2 || customerName.length > 120) {
    throw new BookingError(400, 'INVALID_NAME', 'Customer name is required', 'customerName');
  }
  if (!isValidEgyptianMobile(customerPhone)) {
    throw new BookingError(400, 'INVALID_MOBILE', 'Customer phone must be an 11-digit Egyptian mobile number', 'customerPhone');
  }

  const win = resolveBookingWindow(payload);
  const now = clock.now();

  try {
    return await withTransaction(async (client) => {
      const court = await requireOwnedCourt(client, parsedCourtId, ownerId);
      if (court.status !== 'APPROVED') {
        throw new BookingError(400, 'COURT_NOT_APPROVED', 'Court must be approved before accepting bookings');
      }

      const openMin = parseTimeToMinutes(court.open_time);
      const closeMin = parseTimeToMinutes(court.close_time);
      if (win.startMin < openMin) {
        throw new BookingError(400, 'OUTSIDE_OPENING_HOURS', 'Booking cannot start before court opening time', 'startTime');
      }
      if (win.endMin > closeMin) {
        throw new BookingError(400, 'PAST_CLOSING_TIME', 'Booking cannot extend past court closing time', 'durationMinutes');
      }

      const closedRes = await client.query(
        `SELECT 1 FROM closed_periods
         WHERE court_id = $1 AND start_at < $3 AND end_at > $2
         LIMIT 1`,
        [parsedCourtId, win.startDate, win.endDate]
      );
      if (closedRes.rows.length > 0) {
        throw new BookingError(409, 'COURT_CLOSED', 'The court is closed during the selected time');
      }

      const commRes = await client.query(`SELECT value FROM platform_settings WHERE key = 'commission_rate' LIMIT 1`);
      const commRate = commRes.rows.length > 0 ? Number(commRes.rows[0].value) : 10;
      const amounts = calculateQuoteAmounts(court.price_per_hour, win.durationMinutes, commRate);

      const dateTag = formatCairoDate(now).replace(/-/g, '').slice(2);
      const rand = crypto.randomBytes(4).toString('hex').slice(0, 6).toUpperCase();
      const bookingNumber = `SLT-M-${dateTag}-${rand}`;

      const insertRes = await client.query(
        `INSERT INTO bookings (
           booking_number, court_id, player_id, start_at, end_at, status, source,
           customer_name, customer_phone, price_per_hour, total_price,
           deposit_amount, deposit_status, commission_rate, commission_amount, created_at
         )
         VALUES ($1, $2, NULL, $3, $4, 'CONFIRMED', 'MANUAL', $5, $6, $7, $8, 0, 'PAID', $9, $10, $11)
         RETURNING id, booking_number, status, source, created_at`,
        [
          bookingNumber,
          parsedCourtId,
          win.startDate,
          win.endDate,
          customerName,
          customerPhone,
          amounts.pricePerHour,
          amounts.totalPrice,
          amounts.commissionRate,
          amounts.commissionAmount,
          now
        ]
      );

      const b = insertRes.rows[0];
      return {
        id: b.id,
        bookingNumber: b.booking_number,
        courtId: parsedCourtId,
        courtName: court.name,
        courtNameAr: court.name_ar || court.name,
        date: win.dateStr,
        startTime: win.startTime,
        endTime: win.endTime,
        durationMinutes: amounts.durationMinutes,
        totalPrice: amounts.totalPrice,
        commissionRate: amounts.commissionRate,
        commissionAmount: amounts.commissionAmount,
        status: b.status,
        source: b.source,
        customerName,
        customerPhone
      };
    });
  } catch (err) {
    if (err && err.code === '23P01') {
      throw new BookingError(409, 'SLOT_UNAVAILABLE', 'This slot is no longer available');
    }
    throw err;
  }
}

/**
 * FR-36: List bookings across the owner's courts filtered by date (YYYY-MM-DD) and/or status.
 */
async function listOwnerBookings(ownerId, { date, status, courtId } = {}) {
  const now = clock.now();

  // Transition finished bookings on this owner's courts
  const ownerCourtsRes = await query(
    `SELECT c.id FROM courts c
     INNER JOIN venues v ON v.id = c.venue_id
     WHERE v.owner_id = $1`,
    [ownerId]
  );
  for (const row of ownerCourtsRes.rows) {
    await completeFinishedBookings({ now, courtId: row.id });
  }

  const conditions = [`v.owner_id = $1`];
  const params = [ownerId];

  if (courtId && /^\d+$/.test(String(courtId))) {
    params.push(Number(courtId));
    conditions.push(`b.court_id = $${params.length}`);
  }

  if (status && ['CONFIRMED', 'COMPLETED', 'CANCELLED', 'NO_SHOW'].includes(String(status).toUpperCase())) {
    params.push(String(status).toUpperCase());
    conditions.push(`b.status = $${params.length}`);
  }

  if (date && /^\d{4}-\d{2}-\d{2}$/.test(String(date).trim())) {
    const cleanDate = String(date).trim();
    const startUtc = cairoWallClockToDate(cleanDate, 0);
    const endUtc = cairoWallClockToDate(addDaysToDateString(cleanDate, 1), 0);
    params.push(startUtc, endUtc);
    conditions.push(`b.start_at >= $${params.length - 1} AND b.start_at < $${params.length}`);
  }

  const res = await query(
    `SELECT
       b.id, b.booking_number, b.court_id, b.player_id, b.start_at, b.end_at,
       b.status, b.source, b.customer_name, b.customer_phone,
       b.total_price, b.deposit_amount, b.deposit_status, b.commission_amount, b.fine_amount,
       c.name AS court_name, c.name_ar AS court_name_ar,
       v.name AS venue_name, v.name_ar AS venue_name_ar,
       u.name AS player_name, u.mobile AS player_mobile
     FROM bookings b
     INNER JOIN courts c ON c.id = b.court_id
     INNER JOIN venues v ON v.id = c.venue_id
     LEFT JOIN users u ON u.id = b.player_id
     WHERE ${conditions.join(' AND ')}
     ORDER BY b.start_at DESC, b.id DESC`,
    params
  );

  return res.rows.map((r) => {
    const startDate = new Date(r.start_at);
    const endDate = new Date(r.end_at);
    const sp = getCairoParts(startDate);
    const startMin = sp.hour * 60 + sp.minute;
    const durMin = Math.round((endDate.getTime() - startDate.getTime()) / 60000);
    return {
      id: r.id,
      bookingNumber: r.booking_number,
      courtId: r.court_id,
      courtName: r.court_name,
      courtNameAr: r.court_name_ar || r.court_name,
      venueName: r.venue_name,
      venueNameAr: r.venue_name_ar || r.venue_name,
      date: formatCairoDate(startDate),
      startTime: minutesToTimeString(startMin),
      endTime: minutesToTimeString(startMin + durMin),
      startAt: startDate.toISOString(),
      endAt: endDate.toISOString(),
      status: r.status,
      source: r.source,
      customerName: r.source === 'MANUAL' ? r.customer_name : r.player_name,
      customerPhone: r.source === 'MANUAL' ? r.customer_phone : r.player_mobile,
      totalPrice: roundCurrency(r.total_price),
      depositAmount: roundCurrency(r.deposit_amount),
      depositStatus: r.deposit_status,
      commissionAmount: roundCurrency(r.commission_amount),
      fineAmount: roundCurrency(r.fine_amount || 0),
      // DEFECT-01 fix: COMPLETED here only means end_at has passed (completeFinishedBookings
      // runs as a side effect of listing), not that the player was confirmed present.
      canMarkNoShow:
        (r.status === 'CONFIRMED' || r.status === 'COMPLETED') && now.getTime() >= startDate.getTime()
    };
  });
}

/**
 * FR-29, BR-5: Mark a CONFIRMED booking as NO_SHOW after its start time.
 * Forfeits the deposit and adds a fixed 50 EGP fine to the player's total_fines.
 */
async function markBookingNoShow(ownerId, bookingId) {
  const parsedId = Number(bookingId);
  if (!Number.isSafeInteger(parsedId) || parsedId <= 0) {
    throw new BookingError(400, 'INVALID_BOOKING_ID', 'Invalid booking ID');
  }

  const now = clock.now();
  return withTransaction(async (client) => {
    const lockRes = await client.query(
      `SELECT b.id, b.player_id, b.start_at, b.status, v.owner_id
       FROM bookings b
       INNER JOIN courts c ON c.id = b.court_id
       INNER JOIN venues v ON v.id = c.venue_id
       WHERE b.id = $1
       FOR UPDATE OF b`,
      [parsedId]
    );

    if (lockRes.rows.length === 0) {
      throw new BookingError(404, 'BOOKING_NOT_FOUND', 'Booking not found');
    }

    const target = lockRes.rows[0];
    if (target.owner_id !== ownerId) {
      throw new BookingError(403, 'FORBIDDEN', 'You do not own this booking’s court');
    }
    // DEFECT-01 fix: completeFinishedBookings() auto-flips a CONFIRMED booking to
    // COMPLETED purely because end_at has passed (a side effect of merely listing
    // bookings) -- that is not a claim the player actually showed up, so a
    // COMPLETED booking must still be eligible for a genuine NO_SHOW report.
    if (target.status !== 'CONFIRMED' && target.status !== 'COMPLETED') {
      throw new BookingError(400, 'BOOKING_NOT_CONFIRMED', 'Only confirmed or completed bookings can be marked as no-show');
    }
    if (now.getTime() < new Date(target.start_at).getTime()) {
      throw new BookingError(400, 'BEFORE_START_TIME', 'Cannot mark no-show before the booking start time');
    }

    await client.query(
      `UPDATE bookings
       SET status = 'NO_SHOW', deposit_status = 'FORFEITED', fine_amount = $1
       WHERE id = $2`,
      [NO_SHOW_FINE_EGP, parsedId]
    );

    let updatedPlayerFines = null;
    if (target.player_id) {
      const userRes = await client.query(
        `UPDATE users
         SET total_fines = total_fines + $1, updated_at = $2
         WHERE id = $3
         RETURNING total_fines`,
        [NO_SHOW_FINE_EGP, now, target.player_id]
      );
      updatedPlayerFines = roundCurrency(userRes.rows[0].total_fines);
    }

    return {
      id: parsedId,
      status: 'NO_SHOW',
      depositStatus: 'FORFEITED',
      fineAmount: NO_SHOW_FINE_EGP,
      playerTotalFines: updatedPlayerFines
    };
  });
}

/**
 * Compute ISO week key (YYYY-Www) or month/day key in Africa/Cairo for revenue grouping.
 */
function getBucketKey(date, period) {
  const dateStr = formatCairoDate(date);
  if (period === 'day') return dateStr;
  if (period === 'month') return dateStr.slice(0, 7);

  // week: Monday-start week key (YYYY-MM-DD of Monday)
  const [y, m, d] = dateStr.split('-').map(Number);
  const utc = new Date(Date.UTC(y, m - 1, d));
  const dow = (utc.getUTCDay() + 6) % 7; // Mon=0..Sun=6
  utc.setUTCDate(utc.getUTCDate() - dow);
  return `${utc.getUTCFullYear()}-${String(utc.getUTCMonth() + 1).padStart(2, '0')}-${String(utc.getUTCDate()).padStart(2, '0')}`;
}

/**
 * FR-37: Revenue report per court and by day/week/month with platform commission deducted.
 */
async function getOwnerRevenueReport(ownerId, { period = 'month', courtId } = {}) {
  const cleanPeriod = ['day', 'week', 'month'].includes(period) ? period : 'month';
  const conditions = [`v.owner_id = $1`, `b.status IN ('CONFIRMED', 'COMPLETED')`];
  const params = [ownerId];

  if (courtId && /^\d+$/.test(String(courtId))) {
    params.push(Number(courtId));
    conditions.push(`b.court_id = $${params.length}`);
  }

  const res = await query(
    `SELECT
       b.id, b.court_id, b.start_at, b.total_price, b.commission_amount,
       c.name AS court_name, c.name_ar AS court_name_ar
     FROM bookings b
     INNER JOIN courts c ON c.id = b.court_id
     INNER JOIN venues v ON v.id = c.venue_id
     WHERE ${conditions.join(' AND ')}
     ORDER BY b.start_at ASC`,
    params
  );

  const byCourtMap = new Map();
  const seriesMap = new Map();
  let totalGross = 0;
  let totalCommission = 0;

  for (const row of res.rows) {
    const gross = roundCurrency(row.total_price);
    const commission = roundCurrency(row.commission_amount);
    const net = roundCurrency(gross - commission);

    totalGross = roundCurrency(totalGross + gross);
    totalCommission = roundCurrency(totalCommission + commission);

    const courtAgg = byCourtMap.get(row.court_id) || {
      courtId: row.court_id,
      courtName: row.court_name,
      courtNameAr: row.court_name_ar || row.court_name,
      bookingCount: 0,
      grossRevenue: 0,
      commission: 0,
      netRevenue: 0
    };
    courtAgg.bookingCount += 1;
    courtAgg.grossRevenue = roundCurrency(courtAgg.grossRevenue + gross);
    courtAgg.commission = roundCurrency(courtAgg.commission + commission);
    courtAgg.netRevenue = roundCurrency(courtAgg.netRevenue + net);
    byCourtMap.set(row.court_id, courtAgg);

    const bucketKey = getBucketKey(new Date(row.start_at), cleanPeriod);
    const bucketAgg = seriesMap.get(bucketKey) || {
      label: bucketKey,
      bookingCount: 0,
      grossRevenue: 0,
      commission: 0,
      netRevenue: 0
    };
    bucketAgg.bookingCount += 1;
    bucketAgg.grossRevenue = roundCurrency(bucketAgg.grossRevenue + gross);
    bucketAgg.commission = roundCurrency(bucketAgg.commission + commission);
    bucketAgg.netRevenue = roundCurrency(bucketAgg.netRevenue + net);
    seriesMap.set(bucketKey, bucketAgg);
  }

  return {
    period: cleanPeriod,
    totals: {
      bookingCount: res.rows.length,
      grossRevenue: totalGross,
      commission: totalCommission,
      netRevenue: roundCurrency(totalGross - totalCommission)
    },
    byCourt: [...byCourtMap.values()],
    series: [...seriesMap.values()]
  };
}

/**
 * FR-38: List all non-deleted reviews for the owner's courts.
 */
async function listOwnerReviews(ownerId) {
  const res = await query(
    `SELECT
       r.id, r.court_id, r.rating, r.comment, r.created_at,
       c.name AS court_name, c.name_ar AS court_name_ar,
       u.name AS player_name
     FROM reviews r
     INNER JOIN courts c ON c.id = r.court_id
     INNER JOIN venues v ON v.id = c.venue_id
     INNER JOIN users u ON u.id = r.player_id
     WHERE v.owner_id = $1 AND r.is_deleted = FALSE
     ORDER BY r.created_at DESC, r.id DESC`,
    [ownerId]
  );

  return res.rows.map((r) => ({
    id: r.id,
    courtId: r.court_id,
    courtName: r.court_name,
    courtNameAr: r.court_name_ar || r.court_name,
    playerName: r.player_name,
    rating: Number(r.rating),
    comment: r.comment || '',
    createdAt: r.created_at
  }));
}

module.exports = {
  NO_SHOW_FINE_EGP,
  listOwnerVenuesAndCourts,
  createVenue,
  createCourt,
  updateCourt,
  softDeleteCourt,
  listOwnerClosedPeriods,
  createClosedPeriod,
  deleteClosedPeriod,
  createManualBooking,
  listOwnerBookings,
  markBookingNoShow,
  getOwnerRevenueReport,
  listOwnerReviews
};
