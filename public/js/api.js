(function initSlotifyApi(global) {
  /**
   * Execute a same-origin JSON API request with session cookie support.
   * Throws an Error enriched with status, code, and field on non-2xx responses.
   *
   * @param {string} url
   * @param {RequestInit & { body?: any }} [options]
   * @returns {Promise<any>}
   */
  async function apiRequest(url, options = {}) {
    const headers = { ...(options.headers || {}) };
    let body = options.body;

    if (body !== undefined && typeof body !== 'string') {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(body);
    }

    let response;
    try {
      response = await fetch(url, {
        ...options,
        headers,
        body,
        credentials: 'same-origin'
      });
    } catch (_networkErr) {
      const err = new Error('Network request failed');
      err.code = 'NETWORK_ERROR';
      throw err;
    }

    let data = null;
    try {
      data = await response.json();
    } catch (_jsonErr) {
      data = null;
    }

    if (!response.ok) {
      const err = new Error(data?.error || `HTTP ${response.status}`);
      err.status = response.status;
      err.code = data?.code || 'VALIDATION_ERROR';
      err.field = data?.field || null;
      throw err;
    }

    return data;
  }

  global.Slotify = global.Slotify || {};
  global.Slotify.api = { apiRequest };
})(window);
