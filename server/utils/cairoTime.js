/**
 * Africa/Cairo timezone helpers using IANA tzdata via Intl.DateTimeFormat.
 * Handles both standard UTC+2 and Egypt DST UTC+3 transitions accurately.
 */

const CAIRO_TZ = 'Africa/Cairo';

const partsFormatter = new Intl.DateTimeFormat('en-US', {
  timeZone: CAIRO_TZ,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23'
});

/**
 * Extract numeric wall-clock components in Africa/Cairo for a given Date.
 *
 * @param {Date} date
 * @returns {{ year: number, month: number, day: number, hour: number, minute: number, second: number }}
 */
function getCairoParts(date) {
  const map = {};
  for (const part of partsFormatter.formatToParts(date)) {
    if (part.type !== 'literal') {
      map[part.type] = Number(part.value);
    }
  }
  return {
    year: map.year,
    month: map.month,
    day: map.day,
    hour: map.hour === 24 ? 0 : map.hour,
    minute: map.minute,
    second: map.second
  };
}

/**
 * Format a Date as YYYY-MM-DD in Africa/Cairo.
 *
 * @param {Date} date
 * @returns {string}
 */
function formatCairoDate(date) {
  const p = getCairoParts(date);
  return `${String(p.year).padStart(4, '0')}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
}

/**
 * Format a Date as HH:MM (24-hour) in Africa/Cairo.
 *
 * @param {Date} date
 * @returns {string}
 */
function formatCairoTime(date) {
  const p = getCairoParts(date);
  return `${String(p.hour).padStart(2, '0')}:${String(p.minute).padStart(2, '0')}`;
}

/**
 * Add calendar days to a YYYY-MM-DD date string cleanly without DST drift.
 *
 * @param {string} dateStr - YYYY-MM-DD
 * @param {number} daysToAdd
 * @returns {string} YYYY-MM-DD
 */
function addDaysToDateString(dateStr, daysToAdd) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const utc = new Date(Date.UTC(y, m - 1, d + daysToAdd));
  return `${String(utc.getUTCFullYear()).padStart(4, '0')}-${String(utc.getUTCMonth() + 1).padStart(2, '0')}-${String(utc.getUTCDate()).padStart(2, '0')}`;
}

/**
 * Convert an Africa/Cairo local date (YYYY-MM-DD) and time (HH:MM or total minutes from 00:00)
 * into an exact UTC Date instance.
 *
 * @param {string} dateStr - YYYY-MM-DD
 * @param {number} minutesFromMidnight - e.g. 480 for 08:00, 1440 for 24:00
 * @returns {Date}
 */
function cairoWallClockToDate(dateStr, minutesFromMidnight) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const hours = Math.floor(minutesFromMidnight / 60);
  const minutes = minutesFromMidnight % 60;

  let guessMs = Date.UTC(y, m - 1, d, hours, minutes, 0, 0);
  // Two refinement passes handle any DST offset transition boundary accurately
  for (let i = 0; i < 2; i += 1) {
    const p = getCairoParts(new Date(guessMs));
    const wallAsUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second, 0);
    const targetAsUtc = Date.UTC(y, m - 1, d, hours, minutes, 0, 0);
    guessMs += targetAsUtc - wallAsUtc;
  }
  return new Date(guessMs);
}

/**
 * Parse a PostgreSQL TIME string ("HH:MM" or "HH:MM:SS") into minutes since midnight.
 *
 * @param {string} timeStr
 * @returns {number}
 */
function parseTimeToMinutes(timeStr) {
  const [hh, mm] = String(timeStr).split(':').map(Number);
  return hh * 60 + (mm || 0);
}

/**
 * Format minutes from midnight (0..1440) as "HH:MM".
 *
 * @param {number} totalMinutes
 * @returns {string}
 */
function minutesToTimeString(totalMinutes) {
  const hh = Math.floor(totalMinutes / 60);
  const mm = totalMinutes % 60;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

module.exports = {
  CAIRO_TZ,
  getCairoParts,
  formatCairoDate,
  formatCairoTime,
  addDaysToDateString,
  cairoWallClockToDate,
  parseTimeToMinutes,
  minutesToTimeString
};
