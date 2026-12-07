/**
 * Shared input validation helpers (NFR-05).
 */

const EGYPTIAN_MOBILE_REGEX = /^01[0125]\d{8}$/;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const DATE_YYYY_MM_DD_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const OTP_REGEX = /^\d{6}$/;
const SAFE_DATA_IMAGE_REGEX = /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i;
const MAX_PHOTO_LENGTH = 700000;

/**
 * Trim and lowercase an email address.
 *
 * @param {*} email
 * @returns {string}
 */
function normalizeEmail(email) {
  return typeof email === 'string' ? email.trim().toLowerCase() : '';
}

/**
 * Validate standard email syntax.
 *
 * @param {*} email
 * @returns {boolean}
 */
function isValidEmail(email) {
  const normalized = normalizeEmail(email);
  return normalized.length <= 255 && EMAIL_REGEX.test(normalized);
}

/**
 * Validate Egyptian 11-digit mobile numbers starting with 010, 011, 012, or 015.
 *
 * @param {*} mobile
 * @returns {boolean}
 */
function isValidEgyptianMobile(mobile) {
  return typeof mobile === 'string' && EGYPTIAN_MOBILE_REGEX.test(mobile.trim());
}

/**
 * Validate password strength: >= 8 chars, containing at least one letter and one digit.
 *
 * @param {*} password
 * @returns {boolean}
 */
function isValidPassword(password) {
  return (
    typeof password === 'string' &&
    password.length >= 8 &&
    /[a-zA-Z]/.test(password) &&
    /\d/.test(password)
  );
}

/**
 * Validate user display name (2..120 characters after trim).
 *
 * @param {*} name
 * @returns {boolean}
 */
function isValidName(name) {
  if (typeof name !== 'string') return false;
  const trimmed = name.trim();
  return trimmed.length >= 2 && trimmed.length <= 120;
}

/**
 * Validate YYYY-MM-DD date of birth strictly in the past.
 *
 * @param {*} dateStr
 * @param {Date} [referenceDate]
 * @returns {boolean}
 */
function isValidDateOfBirth(dateStr, referenceDate = new Date()) {
  if (typeof dateStr !== 'string' || !DATE_YYYY_MM_DD_REGEX.test(dateStr.trim())) {
    return false;
  }
  const [year, month, day] = dateStr.trim().split('-').map(Number);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  if (
    parsed.getUTCFullYear() !== year ||
    parsed.getUTCMonth() !== month - 1 ||
    parsed.getUTCDate() !== day
  ) {
    return false;
  }
  const todayUtc = new Date(
    Date.UTC(referenceDate.getUTCFullYear(), referenceDate.getUTCMonth(), referenceDate.getUTCDate())
  );
  return parsed < todayUtc && year >= 1900;
}

/**
 * Validate 6-digit numeric OTP code.
 *
 * @param {*} otp
 * @returns {boolean}
 */
function isValidOtp(otp) {
  return typeof otp === 'string' && OTP_REGEX.test(otp.trim());
}

/**
 * Validate optional profile photo (empty/null, safe http(s)/relative path, or base64 image data URI).
 *
 * @param {*} photo
 * @returns {boolean}
 */
function isValidPhoto(photo) {
  if (photo === undefined || photo === null || photo === '') return true;
  if (typeof photo !== 'string') return false;
  const trimmed = photo.trim();
  if (trimmed.length === 0) return true;
  if (trimmed.length > MAX_PHOTO_LENGTH) return false;
  if (SAFE_DATA_IMAGE_REGEX.test(trimmed)) return true;
  if (trimmed.startsWith('/')) return !trimmed.startsWith('//');
  try {
    const url = new URL(trimmed);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

module.exports = {
  normalizeEmail,
  isValidEmail,
  isValidEgyptianMobile,
  isValidPassword,
  isValidName,
  isValidDateOfBirth,
  isValidOtp,
  isValidPhoto
};
