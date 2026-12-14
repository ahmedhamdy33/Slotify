(function initSlotifyI18n(global) {
  const STORAGE_KEY = 'slotify_lang';
  const DEFAULT_LANG = 'ar';
  const cache = {};
  let currentLang = DEFAULT_LANG;
  let currentDict = {};

  /**
   * Read saved language preference safely (try/catch around localStorage).
   *
   * @returns {'ar'|'en'}
   */
  function getStoredLanguage() {
    try {
      const saved = global.localStorage.getItem(STORAGE_KEY);
      if (saved === 'ar' || saved === 'en') return saved;
    } catch (_err) {
      // Ignore storage access errors in restricted contexts
    }
    return DEFAULT_LANG;
  }

  /**
   * Persist language preference safely (try/catch around localStorage).
   *
   * @param {'ar'|'en'} lang
   */
  function saveLanguage(lang) {
    try {
      global.localStorage.setItem(STORAGE_KEY, lang);
    } catch (_err) {
      // Ignore storage access errors in restricted contexts
    }
  }

  /**
   * Load translation dictionary JSON for the requested language.
   *
   * @param {'ar'|'en'} lang
   * @returns {Promise<object>}
   */
  async function loadDictionary(lang) {
    if (cache[lang]) return cache[lang];
    const response = await fetch(`/i18n/${lang}.json`);
    if (!response.ok) {
      throw new Error(`Failed to load ${lang} translations`);
    }
    const dict = await response.json();
    cache[lang] = dict;
    return dict;
  }

  /**
   * Look up a nested dot-separated translation key.
   *
   * @param {string} key
   * @returns {*}
   */
  function t(key) {
    if (!key) return '';
    const parts = key.split('.');
    let node = currentDict;
    for (const part of parts) {
      if (node && typeof node === 'object' && part in node) {
        node = node[part];
      } else {
        return key;
      }
    }
    return node;
  }

  /**
   * Apply RTL/LTR direction and update all [data-i18n*] elements inside root.
   *
   * @param {ParentNode} [root]
   */
  function applyTranslations(root = document) {
    document.documentElement.lang = currentLang;
    document.documentElement.dir = currentLang === 'ar' ? 'rtl' : 'ltr';

    const titleKey = document.body?.dataset?.titleKey;
    if (titleKey) {
      const translatedTitle = t(titleKey);
      if (typeof translatedTitle === 'string' && translatedTitle !== titleKey) {
        document.title = translatedTitle;
      }
    }

    root.querySelectorAll('[data-i18n]').forEach((el) => {
      const val = t(el.dataset.i18n);
      if (typeof val === 'string') el.textContent = val;
    });

    root.querySelectorAll('[data-i18n-placeholder]').forEach((el) => {
      const val = t(el.dataset.i18nPlaceholder);
      if (typeof val === 'string') el.setAttribute('placeholder', val);
    });

    root.querySelectorAll('[data-i18n-aria]').forEach((el) => {
      const val = t(el.dataset.i18nAria);
      if (typeof val === 'string') el.setAttribute('aria-label', val);
    });

    root.querySelectorAll('[data-i18n-alt]').forEach((el) => {
      const val = t(el.dataset.i18nAlt);
      if (typeof val === 'string') el.setAttribute('alt', val);
    });
  }

  /**
   * Switch active UI language, apply translations, and emit slotify:langchange.
   *
   * @param {'ar'|'en'} lang
   */
  async function setLanguage(lang) {
    const target = lang === 'en' ? 'en' : 'ar';
    currentDict = await loadDictionary(target);
    currentLang = target;
    saveLanguage(target);
    applyTranslations(document);
    global.dispatchEvent(new CustomEvent('slotify:langchange', { detail: { lang: currentLang } }));
  }

  /**
   * Initialize translations on page load from stored preference (defaulting to Arabic).
   */
  async function initI18n() {
    const preferred = getStoredLanguage();
    currentDict = await loadDictionary(preferred);
    currentLang = preferred;
    applyTranslations(document);
    return currentLang;
  }

  /**
   * Translate an API error object or error code into the active language (NFR-11).
   *
   * @param {{ code?: string, message?: string } | string} err
   * @returns {string}
   */
  function translateError(err) {
    const code = typeof err === 'string' ? err : err?.code;
    if (code) {
      const mapped = t(`errors.${code}`);
      if (typeof mapped === 'string' && mapped !== `errors.${code}`) {
        return mapped;
      }
    }
    if (err && typeof err === 'object' && err.message && !code) {
      return err.message;
    }
    return t('errors.NETWORK_ERROR');
  }

  /**
   * Return a YYYY-MM-DD calendar date string in Africa/Cairo timezone.
   *
   * @param {number} [offsetDays=0]
   * @returns {string}
   */
  function getCairoDateString(offsetDays = 0) {
    const todayStr = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Africa/Cairo',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).format(new Date());
    if (!offsetDays) return todayStr;
    const [y, m, d] = todayStr.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d + offsetDays)).toISOString().slice(0, 10);
  }

  /**
   * Build the next `count` upcoming Cairo days (default 7) with YYYY-MM-DD values
   * and localized labels (Today, Tomorrow, and weekday + date).
   *
   * @param {number} [count=7]
   * @returns {Array<{ value: string, label: string }>}
   */
  function getUpcomingCairoDays(count = 7) {
    const locale = currentLang === 'ar' ? 'ar-EG' : 'en-US';
    const formatter = new Intl.DateTimeFormat(locale, {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      timeZone: 'Africa/Cairo'
    });

    const days = [];
    for (let offset = 0; offset < count; offset += 1) {
      const value = getCairoDateString(offset);
      const formatted = formatter.format(new Date(`${value}T12:00:00Z`));
      let label = formatted;
      if (offset === 0) label = `${t('home.dateToday')} — ${formatted}`;
      else if (offset === 1) label = `${t('home.dateTomorrow')} — ${formatted}`;
      days.push({ value, label });
    }
    return days;
  }

  global.Slotify = global.Slotify || {};
  global.Slotify.i18n = {
    initI18n,
    setLanguage,
    getLanguage: () => currentLang,
    t,
    applyTranslations,
    translateError,
    getCairoDateString,
    getUpcomingCairoDays
  };
})(window);
