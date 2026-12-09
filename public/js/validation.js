(function initSlotifyValidation(global) {
  const EGYPTIAN_MOBILE_REGEX = /^01[0125]\d{8}$/;
  const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
  const OTP_REGEX = /^\d{6}$/;

  function isValidName(name) {
    return typeof name === 'string' && name.trim().length >= 2 && name.trim().length <= 120;
  }

  function isValidEmail(email) {
    return typeof email === 'string' && EMAIL_REGEX.test(email.trim());
  }

  function isValidEgyptianMobile(mobile) {
    return typeof mobile === 'string' && EGYPTIAN_MOBILE_REGEX.test(mobile.trim());
  }

  function isValidPassword(password) {
    return (
      typeof password === 'string' &&
      password.length >= 8 &&
      /[a-zA-Z]/.test(password) &&
      /\d/.test(password)
    );
  }

  function isValidPastDate(dateStr) {
    if (typeof dateStr !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
    const [y, m, d] = dateStr.split('-').map(Number);
    const parsed = new Date(Date.UTC(y, m - 1, d));
    if (parsed.getUTCFullYear() !== y || parsed.getUTCMonth() !== m - 1 || parsed.getUTCDate() !== d) {
      return false;
    }
    const now = new Date();
    const todayUtc = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    return parsed < todayUtc && y >= 1900;
  }

  function isValidOtp(otp) {
    return typeof otp === 'string' && OTP_REGEX.test(otp.trim());
  }

  function isValidPhoto(photo) {
    if (!photo || !String(photo).trim()) return true;
    const trimmed = String(photo).trim();
    if (trimmed.startsWith('/')) return !trimmed.startsWith('//');
    try {
      const parsed = new URL(trimmed);
      return parsed.protocol === 'http:' || parsed.protocol === 'https:';
    } catch {
      return false;
    }
  }

  function setFieldError(form, fieldName, message) {
    const errEl = form.querySelector(`[data-error-for="${fieldName}"]`);
    if (errEl) errEl.textContent = message || '';
  }

  function clearFormErrors(form) {
    form.querySelectorAll('[data-error-for]').forEach((el) => {
      el.textContent = '';
    });
  }

  function setAlert(el, type, message) {
    if (!el) return;
    if (!message) {
      el.className = 'alert hidden';
      el.textContent = '';
      return;
    }
    el.className = `alert alert--${type}`;
    el.textContent = message;
  }

  global.Slotify = global.Slotify || {};
  global.Slotify.validation = {
    isValidName,
    isValidEmail,
    isValidEgyptianMobile,
    isValidPassword,
    isValidPastDate,
    isValidOtp,
    isValidPhoto,
    setFieldError,
    clearFormErrors,
    setAlert
  };
})(window);
