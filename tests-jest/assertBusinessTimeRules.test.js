/**
 * Black-Box (Equivalence Partitioning + Boundary Value Analysis) and
 * White-Box (branch/decision coverage) tests for the REAL Slotify function
 * assertBusinessTimeRules(court, win, now)  —  server/services/bookingService.js
 *
 * This mirrors the course's ATM/Library style (Lab 8) but is applied to the
 * actual project instead of a toy example, so it can be shown and discussed
 * alongside the Verification report.
 *
 * The function enforces 4 business rules (BR-1, BR-2) with 4 sequential
 * guard clauses, each either throwing a specific error or falling through:
 *   1) win.startMin < openMin                         -> OUTSIDE_OPENING_HOURS
 *   2) win.endMin   > closeMin                        -> PAST_CLOSING_TIME
 *   3) startMs < nowMs + 1 hour                        -> BOOKING_TOO_SOON
 *   4) startMs > nowMs + 7 days                        -> BOOKING_TOO_FAR
 *   else                                                -> passes (no throw)
 *
 * That gives 5 reachable outcomes -> 5 cases needed for 100% branch coverage.
 */

const { assertBusinessTimeRules } = require('../server/services/bookingService');

const ONE_HOUR_MS = 60 * 60 * 1000;
const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

// A real court row shape: open_time/close_time as "HH:MM" strings.
const court = { open_time: '08:00', close_time: '23:00' }; // openMin=480, closeMin=1380

const now = new Date('2026-01-10T10:00:00.000Z');

function win({ startMin, endMin, startDate }) {
  return { startMin, endMin, startDate };
}

describe('Black-Box testing (Equivalence Partitioning + Boundary Value Analysis)', () => {
  // EP_01: invalid partition — start time before opening hours
  test('EP_01: start before opening hours -> OUTSIDE_OPENING_HOURS', () => {
    const w = win({ startMin: 420, endMin: 480, startDate: new Date(now.getTime() + 2 * 24 * 60 * 60 * 1000) });
    expect(() => assertBusinessTimeRules(court, w, now)).toThrow('Booking cannot start before court opening time');
  });

  // EP_02: invalid partition — end time after closing hours
  test('EP_02: end after closing hours -> PAST_CLOSING_TIME', () => {
    const w = win({ startMin: 1350, endMin: 1440, startDate: new Date(now.getTime() + 2 * 24 * 60 * 60 * 1000) });
    expect(() => assertBusinessTimeRules(court, w, now)).toThrow('Booking cannot extend past court closing time');
  });

  // EP_03: valid partition — within hours, more than 1h away, within 7 days
  test('EP_03: within hours and within the 1h-7d window -> approved (no throw)', () => {
    const w = win({ startMin: 600, endMin: 660, startDate: new Date(now.getTime() + 2 * 24 * 60 * 60 * 1000) });
    expect(() => assertBusinessTimeRules(court, w, now)).not.toThrow();
  });

  // BVA around the 1-hour "too soon" boundary
  test('BVA_01: 1ms under the 1-hour boundary -> BOOKING_TOO_SOON', () => {
    const w = win({ startMin: 600, endMin: 660, startDate: new Date(now.getTime() + ONE_HOUR_MS - 1) });
    expect(() => assertBusinessTimeRules(court, w, now)).toThrow('Booking must start at least 1 hour from now');
  });

  test('BVA_02: exactly the 1-hour boundary -> approved (no throw)', () => {
    const w = win({ startMin: 600, endMin: 660, startDate: new Date(now.getTime() + ONE_HOUR_MS) });
    expect(() => assertBusinessTimeRules(court, w, now)).not.toThrow();
  });

  // BVA around the 7-day "too far" boundary
  test('BVA_03: exactly the 7-day boundary -> approved (no throw)', () => {
    const w = win({ startMin: 600, endMin: 660, startDate: new Date(now.getTime() + SEVEN_DAYS_MS) });
    expect(() => assertBusinessTimeRules(court, w, now)).not.toThrow();
  });

  test('BVA_04: 1ms past the 7-day boundary -> BOOKING_TOO_FAR', () => {
    const w = win({ startMin: 600, endMin: 660, startDate: new Date(now.getTime() + SEVEN_DAYS_MS + 1) });
    expect(() => assertBusinessTimeRules(court, w, now)).toThrow('Booking must start within the next 7 days');
  });
});

describe('White-Box testing (branch / decision coverage)', () => {
  // WB_01: 1st if TRUE (rest not reached)
  test('WB_01: startMin < openMin -> OUTSIDE_OPENING_HOURS', () => {
    const w = win({ startMin: 420, endMin: 480, startDate: new Date(now.getTime() + 2 * 24 * 60 * 60 * 1000) });
    expect(() => assertBusinessTimeRules(court, w, now)).toThrow('Booking cannot start before court opening time');
  });

  // WB_02: 1st if FALSE, 2nd if TRUE
  test('WB_02: endMin > closeMin -> PAST_CLOSING_TIME', () => {
    const w = win({ startMin: 1350, endMin: 1440, startDate: new Date(now.getTime() + 2 * 24 * 60 * 60 * 1000) });
    expect(() => assertBusinessTimeRules(court, w, now)).toThrow();
  });

  // WB_03: 1st+2nd if FALSE, 3rd if TRUE
  test('WB_03: startMs < nowMs + 1h -> BOOKING_TOO_SOON', () => {
    const w = win({ startMin: 600, endMin: 660, startDate: new Date(now.getTime() + 30 * 60 * 1000) });
    expect(() => assertBusinessTimeRules(court, w, now)).toThrow();
  });

  // WB_04: 1st+2nd+3rd if FALSE, 4th if TRUE
  test('WB_04: startMs > nowMs + 7d -> BOOKING_TOO_FAR', () => {
    const w = win({ startMin: 600, endMin: 660, startDate: new Date(now.getTime() + 8 * 24 * 60 * 60 * 1000) });
    expect(() => assertBusinessTimeRules(court, w, now)).toThrow();
  });

  // WB_05: all 4 ifs FALSE -> falls through, no throw (the 5th reachable outcome)
  test('WB_05: all guards pass -> no throw', () => {
    const w = win({ startMin: 600, endMin: 660, startDate: new Date(now.getTime() + 2 * 24 * 60 * 60 * 1000) });
    expect(() => assertBusinessTimeRules(court, w, now)).not.toThrow();
  });
});
