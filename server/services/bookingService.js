const crypto = require('crypto');
const { query, withTransaction } = require('../db');
const clock = require('../utils/clock');
const {
  getCairoParts,
  formatCairoDate,
  cairoWallClockToDate,
  parseTimeToMinutes,
  minutesToTimeString
} = require('../utils/cairoTime');

const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const TIME_HHMM_REGEX = /^([01]\d|2[0-3]):([0-5]\d)$/;
const END_TIME_HHMM_REGEX = /^(?:([01]\d|2[0-3]):([0-5]\d)|24:00)$/;
const ONE_HOUR_MS = 60 * 60 * 1000;
const FIVE_HOURS_MS = 5 * 60 * 60 * 1000;
const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

const VALID_PAYMENT_METHODS = new Set(['CARD', 'VODAFONE_CASH', 'INSTAPAY', 'FAWRY']);

/**
 * Domain error carrying HTTP status, machine error code, and optional field name.
 */
class BookingError extends Error {
  constructor(status, code, message, field = null) {
    super(message);
    this.status = status;
    this.code = code;
    this.field = field;
  }
}

/**
 * Round monetary values to 2 decimal places without floating-point drift.
 *
 * @param {number} value
 * @returns {number}
 */
function roundCurrency(value) {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
}

/**
 * BR-3, BR-4, FR-14, FR-15, FR-45:
 * Compute total price, 15% online deposit, remaining venue amount, and commission.
 *
 * @param {number} pricePerHour
 * @param {number} durationMinutes
 * @param {number} [commissionRate=10]
 */
function calculateQuoteAmounts(pricePerHour, durationMinutes, commissionRate = 10) {
  const rate = Number(pricePerHour);
  const durationHours = durationMinutes / 60;
  const totalPrice = roundCurrency(rate * durationHours);
  const depositAmount = roundCurrency(totalPrice * 0.15);
  const remainingAmount = roundCurrency(totalPrice - depositAmount);
  const commissionAmount = roundCurrency(totalPrice * (Number(commissionRate) / 100));

  return {
    pricePerHour: roundCurrency(rate),
    durationMinutes,
    durationHours,
    totalPrice,
    depositAmount,
    remainingAmount,
    commissionRate: roundCurrency(commissionRate),
    commissionAmount
  };
}

/**
 * Validate YYYY-MM-DD represents an actual calendar date.
 */
function isRealCalendarDate(dateStr) {
  if (typeof dateStr !== 'string' || !DATE_REGEX.test(dateStr)) return false;
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

/**
 * Parse and normalize booking time inputs into Africa/Cairo wall-clock and UTC Date bounds.
 * Accepts either { date, startTime, durationMinutes | endTime } or { startAt, endAt }.
 *
 * @param {object} input
 */
function resolveBookingWindow(input) {
  if (input.startAt && input.endAt && !input.date) {
    const startDate = new Date(input.startAt);
    const endDate = new Date(input.endAt);
    if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime())) {
      throw new BookingError(400, 'INVALID_TIME_RANGE', 'Invalid startAt or endAt timestamp');
    }
    if (endDate.getTime() <= startDate.getTime()) {
      throw new BookingError(400, 'INVALID_TIME_RANGE', 'End time must be after start time');
    }
    if (
      startDate.getUTCSeconds() !== 0 ||
      startDate.getUTCMilliseconds() !== 0 ||
      endDate.getUTCSeconds() !== 0 ||
      endDate.getUTCMilliseconds() !== 0
    ) {
      throw new BookingError(400, 'INVALID_SLOT_BOUNDARY', 'Booking times must align to 30-minute slots');
    }

    const durationMinutes = (endDate.getTime() - startDate.getTime()) / 60000;
    if (!Number.isInteger(durationMinutes) || durationMinutes < 30 || durationMinutes % 30 !== 0) {
      throw new BookingError(400, 'INVALID_DURATION', 'Duration must be a multiple of 30 minutes', 'durationMinutes');
    }

    const sp = getCairoParts(startDate);
    if (sp.minute !== 0 && sp.minute !== 30) {
      throw new BookingError(400, 'INVALID_SLOT_BOUNDARY', 'Start time must align to :00 or :30', 'startTime');
    }

    const dateStr = formatCairoDate(startDate);
    const startMin = sp.hour * 60 + sp.minute;
    const endMin = startMin + durationMinutes;
    if (endMin > 1440) {
      throw new BookingError(400, 'PAST_CLOSING_TIME', 'Booking cannot cross midnight or closing time', 'durationMinutes');
    }

    return {
      dateStr,
      startTime: minutesToTimeString(startMin),
      endTime: minutesToTimeString(endMin),
      startMin,
      endMin,
      durationMinutes,
      startDate,
      endDate
    };
  }

  const dateStr = input.date ? String(input.date).trim() : '';
  if (!isRealCalendarDate(dateStr)) {
    throw new BookingError(400, 'INVALID_DATE', 'Date must be a valid YYYY-MM-DD date', 'date');
  }

  const startTimeRaw = String(input.startTime ?? input.start ?? '').trim();
  const startMatch = startTimeRaw.match(TIME_HHMM_REGEX);
  if (!startMatch) {
    throw new BookingError(400, 'INVALID_START_TIME', 'Start time must be in HH:MM format', 'startTime');
  }

  const startHour = Number(startMatch[1]);
  const startMinute = Number(startMatch[2]);
  if (startMinute !== 0 && startMinute !== 30) {
    throw new BookingError(400, 'INVALID_SLOT_BOUNDARY', 'Start time must align to :00 or :30', 'startTime');
  }
  const startMin = startHour * 60 + startMinute;

  let durationMinutes;
  if (input.durationMinutes !== undefined && input.durationMinutes !== null && String(input.durationMinutes).trim() !== '') {
    const parsedDur = Number(input.durationMinutes);
    if (!Number.isInteger(parsedDur) || parsedDur < 30 || parsedDur % 30 !== 0) {
      throw new BookingError(400, 'INVALID_DURATION', 'Duration must be a positive multiple of 30 minutes', 'durationMinutes');
    }
    durationMinutes = parsedDur;
  } else if (input.endTime) {
    const endRaw = String(input.endTime).trim();
    if (!END_TIME_HHMM_REGEX.test(endRaw)) {
      throw new BookingError(400, 'INVALID_TIME_RANGE', 'End time must be in HH:MM format', 'endTime');
    }
    const endMinCandidate = endRaw === '24:00' ? 1440 : parseTimeToMinutes(endRaw);
    durationMinutes = endMinCandidate - startMin;
    if (durationMinutes < 30 || durationMinutes % 30 !== 0) {
      throw new BookingError(400, 'INVALID_DURATION', 'Duration must be a positive multiple of 30 minutes', 'durationMinutes');
    }
  } else {
    throw new BookingError(400, 'INVALID_DURATION', 'Booking duration is required', 'durationMinutes');
  }

  const endMin = startMin + durationMinutes;
  if (endMin > 1440) {
    throw new BookingError(400, 'PAST_CLOSING_TIME', 'Booking cannot pass closing time', 'durationMinutes');
  }

  const startDate = cairoWallClockToDate(dateStr, startMin);
  const endDate = cairoWallClockToDate(dateStr, endMin);

  return {
    dateStr,
    startTime: minutesToTimeString(startMin),
    endTime: minutesToTimeString(endMin),
    startMin,
    endMin,
    durationMinutes,
    startDate,
    endDate
  };
}

/**
 * Fetch an APPROVED, non-deleted court with venue and area metadata.
 *
 * @param {object} executor - db module or transaction PoolClient
 * @param {number} courtId
 */
async function loadApprovedCourt(executor, courtId) {
  const res = await executor.query(
    `SELECT
       c.id,
       c.name,
       c.name_ar,
       c.price_per_hour,
       TO_CHAR(c.open_time, 'HH24:MI') AS open_time,
       TO_CHAR(c.close_time, 'HH24:MI') AS close_time,
       c.status,
       v.id AS venue_id,
       v.owner_id,
       v.name AS venue_name,
       v.name_ar AS venue_name_ar,
       v.address AS venue_address,
       a.name AS area_name,
       a.name_ar AS area_name_ar,
       a.city AS area_city,
       a.city_ar AS area_city_ar,
       s.slug AS sport_slug,
       s.name AS sport_name,
       s.name_ar AS sport_name_ar
     FROM courts c
     INNER JOIN venues v ON v.id = c.venue_id
     INNER JOIN areas a ON a.id = v.area_id
     INNER JOIN sports s ON s.id = c.sport_id
     WHERE c.id = $1
       AND c.status = 'APPROVED'
       AND c.is_deleted = FALSE
       AND v.is_deleted = FALSE
     LIMIT 1`,
    [courtId]
  );
  if (res.rows.length === 0) {
    throw new BookingError(404, 'COURT_NOT_FOUND', 'Court not found or not available for booking');
  }
  return res.rows[0];
}

/**
 * Enforce BR-1 and BR-2: operating hours, >= 1 hour notice, and <= 7 days ahead.
 */
function assertBusinessTimeRules(court, win, now) {
  const openMin = parseTimeToMinutes(court.open_time);
  const closeMin = parseTimeToMinutes(court.close_time);

  if (win.startMin < openMin) {
    throw new BookingError(400, 'OUTSIDE_OPENING_HOURS', 'Booking cannot start before court opening time', 'startTime');
  }
  if (win.endMin > closeMin) {
    throw new BookingError(400, 'PAST_CLOSING_TIME', 'Booking cannot extend past court closing time', 'durationMinutes');
  }

  const startMs = win.startDate.getTime();
  const nowMs = now.getTime();

  if (startMs < nowMs + ONE_HOUR_MS) {
    throw new BookingError(400, 'BOOKING_TOO_SOON', 'Booking must start at least 1 hour from now', 'startTime');
  }
  if (startMs > nowMs + SEVEN_DAYS_MS) {
    throw new BookingError(400, 'BOOKING_TOO_FAR', 'Booking must start within the next 7 days', 'date');
  }
}

/**
 * Verify the requested window does not overlap any closed period or CONFIRMED booking.
 */
async function assertSlotFree(executor, courtId, startDate, endDate) {
  const closedRes = await executor.query(
    `SELECT 1 FROM closed_periods
     WHERE court_id = $1 AND start_at < $3 AND end_at > $2
     LIMIT 1`,
    [courtId, startDate, endDate]
  );
  if (closedRes.rows.length > 0) {
    throw new BookingError(409, 'COURT_CLOSED', 'The court is closed during the selected time');
  }

  const bookedRes = await executor.query(
    `SELECT 1 FROM bookings
     WHERE court_id = $1 AND status = 'CONFIRMED' AND start_at < $3 AND end_at > $2
     LIMIT 1`,
    [courtId, startDate, endDate]
  );
  if (bookedRes.rows.length > 0) {
    throw new BookingError(409, 'SLOT_UNAVAILABLE', 'This slot is no longer available');
  }
}

/**
 * Read active platform commission percentage from platform_settings (default 10%).
 */
async function getPlatformCommissionRate(executor) {
  const res = await executor.query(
    `SELECT value FROM platform_settings WHERE key = 'commission_rate' LIMIT 1`
  );
  if (res.rows.length === 0) return 10;
  const parsed = Number(res.rows[0].value);
  return Number.isFinite(parsed) && parsed >= 0 && parsed <= 100 ? parsed : 10;
}

/**
 * Generate a unique human-readable booking number (e.g. SLT-261210-A4F91C).
 */
function generateBookingNumber(now) {
  const dateTag = formatCairoDate(now).replace(/-/g, '').slice(2);
  const rand = crypto.randomBytes(4).toString('hex').slice(0, 6).toUpperCase();
  return `SLT-${dateTag}-${rand}`;
}

/**
 * FR-14, FR-15: Build a validated booking quote without mutating the database.
 *
 * @param {object} input
 */
async function getBookingQuote(input) {
  const rawCourtId = Number(input.courtId ?? input.court_id);
  if (!Number.isSafeInteger(rawCourtId) || rawCourtId <= 0) {
    throw new BookingError(400, 'INVALID_COURT_ID', 'Valid courtId is required', 'courtId');
  }

  const now = clock.now();
  const win = resolveBookingWindow(input);
  const executor = { query };

  const court = await loadApprovedCourt(executor, rawCourtId);
  assertBusinessTimeRules(court, win, now);
  await assertSlotFree(executor, rawCourtId, win.startDate, win.endDate);

  const commissionRate = await getPlatformCommissionRate(executor);
  const amounts = calculateQuoteAmounts(court.price_per_hour, win.durationMinutes, commissionRate);

  return {
    courtId: court.id,
    courtName: court.name,
    courtNameAr: court.name_ar || court.name,
    sportName: court.sport_name,
    sportNameAr: court.sport_name_ar || court.sport_name,
    venueName: court.venue_name,
    venueNameAr: court.venue_name_ar || court.venue_name,
    venueAddress: court.venue_address,
    areaName: court.area_name,
    areaNameAr: court.area_name_ar || court.area_name,
    openTime: court.open_time,
    closeTime: court.close_time,
    date: win.dateStr,
    startTime: win.startTime,
    endTime: win.endTime,
    startAt: win.startDate.toISOString(),
    endAt: win.endDate.toISOString(),
    durationMinutes: amounts.durationMinutes,
    pricePerHour: amounts.pricePerHour,
    totalPrice: amounts.totalPrice,
    depositAmount: amounts.depositAmount,
    remainingAmount: amounts.remainingAmount
  };
}

/**
 * FR-16 to FR-23, BR-1 to BR-7:
 * Process simulated payment and create a CONFIRMED booking + SUCCESS payment row
 * atomically in ONE database transaction. On FAILURE, creates NO booking row.
 *
 * @param {{ player: object, payload: object }} params
 */
async function createOnlineBooking({ player, payload }) {
  const rawCourtId = Number(payload.courtId ?? payload.court_id);
  if (!Number.isSafeInteger(rawCourtId) || rawCourtId <= 0) {
    throw new BookingError(400, 'INVALID_COURT_ID', 'Valid courtId is required', 'courtId');
  }

  const methodRaw = String(payload.paymentMethod ?? payload.method ?? '').trim().toUpperCase();
  if (!VALID_PAYMENT_METHODS.has(methodRaw)) {
    throw new BookingError(
      400,
      'INVALID_PAYMENT_METHOD',
      'Payment method must be CARD, VODAFONE_CASH, INSTAPAY, or FAWRY',
      'paymentMethod'
    );
  }

  const outcomeRaw = String(
    payload.paymentOutcome ?? payload.outcome ?? payload.paymentStatus ?? ''
  )
    .trim()
    .toUpperCase();
  if (outcomeRaw !== 'SUCCESS' && outcomeRaw !== 'FAILURE' && outcomeRaw !== 'FAILED') {
    throw new BookingError(
      400,
      'INVALID_PAYMENT_OUTCOME',
      'Payment simulation outcome must be SUCCESS or FAILURE',
      'paymentOutcome'
    );
  }
  const isSuccess = outcomeRaw === 'SUCCESS';

  const now = clock.now();
  const win = resolveBookingWindow(payload);

  // Validate court, time rules, and current availability before payment simulation
  const preExecutor = { query };
  const preCourt = await loadApprovedCourt(preExecutor, rawCourtId);
  assertBusinessTimeRules(preCourt, win, now);
  await assertSlotFree(preExecutor, rawCourtId, win.startDate, win.endDate);

  // FR-19, FR-20: On simulated payment FAILURE, create NO booking and leave slot free
  if (!isSuccess) {
    throw new BookingError(
      402,
      'PAYMENT_FAILED',
      'Simulated payment failed. No booking was created and the slot remains free.'
    );
  }

  try {
    const created = await withTransaction(async (client) => {
      const court = await loadApprovedCourt(client, rawCourtId);
      assertBusinessTimeRules(court, win, now);

      // Re-check closed periods inside transaction
      const closedRes = await client.query(
        `SELECT 1 FROM closed_periods
         WHERE court_id = $1 AND start_at < $3 AND end_at > $2
         LIMIT 1`,
        [rawCourtId, win.startDate, win.endDate]
      );
      if (closedRes.rows.length > 0) {
        throw new BookingError(409, 'COURT_CLOSED', 'The court is closed during the selected time');
      }

      const commissionRate = await getPlatformCommissionRate(client);
      const amounts = calculateQuoteAmounts(court.price_per_hour, win.durationMinutes, commissionRate);
      const bookingNumber = generateBookingNumber(now);

      const bookingRes = await client.query(
        `INSERT INTO bookings (
           booking_number,
           court_id,
           player_id,
           start_at,
           end_at,
           status,
           source,
           price_per_hour,
           total_price,
           deposit_amount,
           deposit_status,
           commission_rate,
           commission_amount,
           created_at
         )
         VALUES ($1, $2, $3, $4, $5, 'CONFIRMED', 'ONLINE', $6, $7, $8, 'PAID', $9, $10, $11)
         RETURNING id, booking_number, status, deposit_status, created_at`,
        [
          bookingNumber,
          court.id,
          player.id,
          win.startDate,
          win.endDate,
          amounts.pricePerHour,
          amounts.totalPrice,
          amounts.depositAmount,
          amounts.commissionRate,
          amounts.commissionAmount,
          now
        ]
      );

      const bookingRow = bookingRes.rows[0];

      const paymentRes = await client.query(
        `INSERT INTO payments (booking_id, amount, method, status, paid_at)
         VALUES ($1, $2, $3, 'SUCCESS', $4)
         RETURNING id, amount, method, status, paid_at`,
        [bookingRow.id, amounts.depositAmount, methodRaw, now]
      );

      return {
        id: bookingRow.id,
        bookingNumber: bookingRow.booking_number,
        courtId: court.id,
        courtName: court.name,
        courtNameAr: court.name_ar || court.name,
        sportName: court.sport_name,
        sportNameAr: court.sport_name_ar || court.sport_name,
        venueName: court.venue_name,
        venueNameAr: court.venue_name_ar || court.venue_name,
        venueAddress: court.venue_address,
        areaName: court.area_name,
        areaNameAr: court.area_name_ar || court.area_name,
        date: win.dateStr,
        startTime: win.startTime,
        endTime: win.endTime,
        startAt: win.startDate.toISOString(),
        endAt: win.endDate.toISOString(),
        durationMinutes: amounts.durationMinutes,
        pricePerHour: amounts.pricePerHour,
        totalPrice: amounts.totalPrice,
        depositAmount: amounts.depositAmount,
        remainingAmount: amounts.remainingAmount,
        status: bookingRow.status,
        depositStatus: bookingRow.deposit_status,
        payment: {
          id: paymentRes.rows[0].id,
          amount: Number(paymentRes.rows[0].amount),
          method: paymentRes.rows[0].method,
          status: paymentRes.rows[0].status,
          paidAt: paymentRes.rows[0].paid_at
        },
        createdAt: bookingRow.created_at
      };
    });

    return created;
  } catch (err) {
    // PostgreSQL EXCLUDE constraint violation on concurrent overlapping booking race
    if (err && err.code === '23P01') {
      throw new BookingError(409, 'SLOT_UNAVAILABLE', 'This slot is no longer available');
    }
    throw err;
  }
}

const BOOKING_DETAILS_SELECT = `
  SELECT
    b.id,
    b.booking_number,
    b.court_id,
    b.player_id,
    b.start_at,
    b.end_at,
    b.status,
    b.source,
    b.customer_name,
    b.customer_phone,
    b.price_per_hour,
    b.total_price,
    b.deposit_amount,
    b.deposit_status,
    b.fine_amount,
    b.created_at,
    b.cancelled_at,
    c.name AS court_name,
    c.name_ar AS court_name_ar,
    s.name AS sport_name,
    s.name_ar AS sport_name_ar,
    v.owner_id,
    v.name AS venue_name,
    v.name_ar AS venue_name_ar,
    v.address AS venue_address,
    a.name AS area_name,
    a.name_ar AS area_name_ar,
    p.id AS payment_id,
    p.method AS payment_method,
    p.status AS payment_status,
    p.paid_at
  FROM bookings b
  INNER JOIN courts c ON c.id = b.court_id
  INNER JOIN sports s ON s.id = c.sport_id
  INNER JOIN venues v ON v.id = c.venue_id
  INNER JOIN areas a ON a.id = v.area_id
  LEFT JOIN LATERAL (
    SELECT id, method, status, paid_at
    FROM payments
    WHERE booking_id = b.id
    ORDER BY id DESC
    LIMIT 1
  ) p ON TRUE
`;

/**
 * Serialize a joined booking database row into the public API representation.
 *
 * @param {object} row
 * @param {Date} [now]
 */
function serializeBookingRow(row, now = clock.now()) {
  const startDate = new Date(row.start_at);
  const endDate = new Date(row.end_at);
  const sp = getCairoParts(startDate);
  const startMin = sp.hour * 60 + sp.minute;
  const durationMinutes = Math.round((endDate.getTime() - startDate.getTime()) / 60000);
  const totalPrice = roundCurrency(row.total_price);
  const depositAmount = roundCurrency(row.deposit_amount);
  const remainingAmount = roundCurrency(totalPrice - depositAmount);
  const remainingBeforeStartMs = startDate.getTime() - now.getTime();

  return {
    id: row.id,
    bookingNumber: row.booking_number,
    courtId: row.court_id,
    courtName: row.court_name,
    courtNameAr: row.court_name_ar || row.court_name,
    sportName: row.sport_name,
    sportNameAr: row.sport_name_ar || row.sport_name,
    venueName: row.venue_name,
    venueNameAr: row.venue_name_ar || row.venue_name,
    venueAddress: row.venue_address,
    areaName: row.area_name,
    areaNameAr: row.area_name_ar || row.area_name,
    date: formatCairoDate(startDate),
    startTime: minutesToTimeString(startMin),
    endTime: minutesToTimeString(startMin + durationMinutes),
    startAt: startDate.toISOString(),
    endAt: endDate.toISOString(),
    durationMinutes,
    pricePerHour: roundCurrency(row.price_per_hour),
    totalPrice,
    depositAmount,
    remainingAmount,
    fineAmount: roundCurrency(row.fine_amount || 0),
    status: row.status,
    depositStatus: row.deposit_status,
    canCancel: row.status === 'CONFIRMED' && remainingBeforeStartMs > 0,
    willReturnDeposit: row.status === 'CONFIRMED' && remainingBeforeStartMs >= FIVE_HOURS_MS,
    paymentMethod: row.payment_method || null,
    paymentStatus: row.payment_status || null,
    paidAt: row.paid_at || null,
    createdAt: row.created_at,
    cancelledAt: row.cancelled_at || null
  };
}

/**
 * Mark finished CONFIRMED bookings (end_at <= now) as COMPLETED using the injectable clock.
 * Can be scoped to a player, court, or single booking so test clocks never affect unrelated rows.
 *
 * @param {{ now?: Date, playerId?: number, courtId?: number, bookingId?: number, bookingNumber?: string }} [options]
 * @returns {Promise<number>} Number of bookings transitioned to COMPLETED.
 */
async function completeFinishedBookings(options = {}) {
  const now = options.now || clock.now();
  const conditions = [`status = 'CONFIRMED'`, `end_at <= $1`];
  const params = [now];

  if (options.playerId) {
    params.push(options.playerId);
    conditions.push(`player_id = $${params.length}`);
  }
  if (options.courtId) {
    params.push(options.courtId);
    conditions.push(`court_id = $${params.length}`);
  }
  if (options.bookingId) {
    params.push(options.bookingId);
    conditions.push(`id = $${params.length}`);
  }
  if (options.bookingNumber) {
    params.push(options.bookingNumber);
    conditions.push(`UPPER(booking_number) = UPPER($${params.length})`);
  }

  const res = await query(
    `UPDATE bookings
     SET status = 'COMPLETED'
     WHERE ${conditions.join(' AND ')}`,
    params
  );
  return res.rowCount || 0;
}

/**
 * FR-24: List a player's upcoming (CONFIRMED) and past (COMPLETED, CANCELLED, NO_SHOW) bookings.
 *
 * @param {{ playerId: number }} params
 */
async function listPlayerBookings({ playerId }) {
  const now = clock.now();
  await completeFinishedBookings({ now, playerId });

  const res = await query(
    `${BOOKING_DETAILS_SELECT}
     WHERE b.player_id = $1
     ORDER BY b.start_at DESC, b.id DESC`,
    [playerId]
  );

  const bookings = res.rows.map((r) => serializeBookingRow(r, now));
  const upcoming = bookings
    .filter((b) => b.status === 'CONFIRMED')
    .sort((a, b) => new Date(a.startAt).getTime() - new Date(b.startAt).getTime());
  const past = bookings.filter((b) => b.status !== 'CONFIRMED');

  return {
    now: now.toISOString(),
    upcoming,
    past,
    bookings
  };
}

/**
 * FR-25 to FR-28: Cancel an upcoming CONFIRMED booking before its start time.
 * - >= 5 hours remaining -> depositStatus becomes RETURNED
 * - < 5 hours remaining -> depositStatus becomes FORFEITED
 * - At or after start time -> refused with HTTP 400
 *
 * @param {{ identifier: string, player: object }} params
 */
async function cancelPlayerBooking({ identifier, player }) {
  const raw = String(identifier || '').trim();
  if (!raw) {
    throw new BookingError(400, 'INVALID_BOOKING_ID', 'Booking identifier is required');
  }

  const now = clock.now();
  const isNumericId = /^\d+$/.test(raw);

  return withTransaction(async (client) => {
    const lockRes = await client.query(
      `SELECT id, player_id, start_at, end_at, status
       FROM bookings
       WHERE ${isNumericId ? 'id = $1' : 'UPPER(booking_number) = UPPER($1)'}
       FOR UPDATE`,
      [isNumericId ? Number(raw) : raw]
    );

    if (lockRes.rows.length === 0) {
      throw new BookingError(404, 'BOOKING_NOT_FOUND', 'Booking not found');
    }

    const target = lockRes.rows[0];
    if (target.player_id !== player.id) {
      throw new BookingError(403, 'FORBIDDEN', 'You can only cancel your own bookings');
    }

    if (target.status === 'CANCELLED') {
      throw new BookingError(400, 'ALREADY_CANCELLED', 'This booking is already cancelled');
    }

    const startDate = new Date(target.start_at);
    const remainingMs = startDate.getTime() - now.getTime();

    if (remainingMs <= 0) {
      throw new BookingError(
        400,
        'CANCELLATION_PAST_START',
        'Cancellation is not allowed after the booking start time'
      );
    }

    if (target.status !== 'CONFIRMED') {
      throw new BookingError(
        400,
        'BOOKING_NOT_CANCELLABLE',
        'Only confirmed upcoming bookings can be cancelled'
      );
    }

    const nextDepositStatus = remainingMs >= FIVE_HOURS_MS ? 'RETURNED' : 'FORFEITED';

    await client.query(
      `UPDATE bookings
       SET status = 'CANCELLED',
           deposit_status = $1,
           cancelled_at = $2
       WHERE id = $3`,
      [nextDepositStatus, now, target.id]
    );

    const updatedRes = await client.query(
      `${BOOKING_DETAILS_SELECT}
       WHERE b.id = $1
       LIMIT 1`,
      [target.id]
    );

    return serializeBookingRow(updatedRes.rows[0], now);
  });
}

/**
 * FR-22, FR-23: Retrieve a booking receipt by numeric ID or booking_number,
 * enforcing authorization (player who owns it, court's venue owner, or admin).
 *
 * @param {{ identifier: string, requester: object }} params
 */
async function getBookingReceipt({ identifier, requester }) {
  const raw = String(identifier || '').trim();
  if (!raw) {
    throw new BookingError(400, 'INVALID_BOOKING_ID', 'Booking identifier is required');
  }

  const now = clock.now();
  const isNumericId = /^\d+$/.test(raw);
  if (isNumericId) {
    await completeFinishedBookings({ now, bookingId: Number(raw) });
  } else {
    await completeFinishedBookings({ now, bookingNumber: raw });
  }

  const res = await query(
    `${BOOKING_DETAILS_SELECT}
     WHERE ${isNumericId ? 'b.id = $1' : 'UPPER(b.booking_number) = UPPER($1)'}
     LIMIT 1`,
    [isNumericId ? Number(raw) : raw]
  );

  if (res.rows.length === 0) {
    throw new BookingError(404, 'BOOKING_NOT_FOUND', 'Booking not found');
  }

  const row = res.rows[0];
  const isPlayerOwner = requester.role === 'PLAYER' && row.player_id === requester.id;
  const isVenueOwner = requester.role === 'OWNER' && row.owner_id === requester.id;
  const isAdmin = requester.role === 'ADMIN';

  if (!isPlayerOwner && !isVenueOwner && !isAdmin) {
    throw new BookingError(403, 'FORBIDDEN', 'You do not have permission to view this booking');
  }

  return serializeBookingRow(row, now);
}

module.exports = {
  BookingError,
  calculateQuoteAmounts,
  assertBusinessTimeRules,
  resolveBookingWindow,
  getBookingQuote,
  createOnlineBooking,
  completeFinishedBookings,
  listPlayerBookings,
  cancelPlayerBooking,
  getBookingReceipt
};
