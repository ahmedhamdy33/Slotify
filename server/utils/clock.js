/**
 * Injectable clock utility so time-sensitive flows (OTP expiry, booking windows,
 * cancellation 5-hour rule, reminders) can be deterministically tested.
 */
let nowFn = () => new Date();

/**
 * Return the current Date according to the active clock.
 *
 * @returns {Date}
 */
function now() {
  return new Date(nowFn().getTime());
}

/**
 * Override the clock provider (intended for automated tests).
 *
 * @param {() => Date} fn
 */
function setClock(fn) {
  if (typeof fn !== 'function') {
    throw new TypeError('Clock provider must be a function returning a Date.');
  }
  nowFn = fn;
}

/**
 * Restore the default system clock.
 */
function resetClock() {
  nowFn = () => new Date();
}

module.exports = { now, setClock, resetClock };
