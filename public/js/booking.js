(function initBookingPage(global) {
  let activeQuote = null;
  let paramsState = { courtId: '', date: '', start: '', duration: '60' };

  function pickLocalized(quote, base) {
    if (!quote) return '';
    const lang = global.Slotify.i18n.getLanguage();
    return lang === 'ar' ? quote[`${base}Ar`] || quote[base] : quote[base];
  }

  function renderQuoteView() {
    if (!activeQuote) return;
    const { t } = global.Slotify.i18n;
    const cur = t('booking.currency');

    document.getElementById('q-court').textContent = pickLocalized(activeQuote, 'courtName');
    document.getElementById('q-venue').textContent = pickLocalized(activeQuote, 'venueName');
    document.getElementById('q-date').textContent = activeQuote.date;
    document.getElementById('q-time').textContent = `${activeQuote.startTime} – ${activeQuote.endTime}`;
    document.getElementById('q-rate').textContent = `${activeQuote.pricePerHour.toFixed(2)} ${cur}`;
    document.getElementById('q-total').textContent = `${activeQuote.totalPrice.toFixed(2)} ${cur}`;
    document.getElementById('q-deposit').textContent = `${activeQuote.depositAmount.toFixed(2)} ${cur}`;
    document.getElementById('q-remaining').textContent = `${activeQuote.remainingAmount.toFixed(2)} ${cur}`;

    const payQs = new URLSearchParams({
      courtId: String(activeQuote.courtId),
      date: activeQuote.date,
      start: activeQuote.startTime,
      duration: String(activeQuote.durationMinutes)
    });
    document.getElementById('proceed-payment-btn').href = `/payment.html?${payQs.toString()}`;
  }

  async function loadQuote(durationMinutes, allowFallbackTo30 = false) {
    const alertEl = document.getElementById('booking-alert');
    const panelEl = document.getElementById('booking-panel');
    const proceedBtn = document.getElementById('proceed-payment-btn');
    const { api, i18n, validation } = global.Slotify;

    validation.setAlert(alertEl, 'info', '');

    const qs = new URLSearchParams({
      courtId: paramsState.courtId,
      date: paramsState.date,
      startTime: paramsState.start,
      durationMinutes: String(durationMinutes)
    });

    try {
      const res = await api.apiRequest(`/api/bookings/quote?${qs.toString()}`);
      activeQuote = res.quote;
      paramsState.duration = String(durationMinutes);
      panelEl.classList.remove('hidden');
      proceedBtn.classList.remove('hidden');
      renderQuoteView();
    } catch (err) {
      if (allowFallbackTo30 && String(durationMinutes) !== '30') {
        const durSelect = document.getElementById('booking-duration');
        if (durSelect) durSelect.value = '30';
        return loadQuote(30, false);
      }
      activeQuote = null;
      proceedBtn.classList.add('hidden');
      validation.setAlert(alertEl, 'error', i18n.translateError(err));
    }
  }

  async function initPage(user) {
    const { i18n, validation } = global.Slotify;
    const alertEl = document.getElementById('booking-alert');

    // Guest trying to book is sent to Login (which links to Register)
    if (!user) {
      const next = `${global.location.pathname}${global.location.search}`;
      global.location.href = `/login.html?next=${encodeURIComponent(next)}`;
      return;
    }

    if (user.role !== 'PLAYER') {
      validation.setAlert(alertEl, 'error', i18n.t('booking.playerOnly'));
      return;
    }

    const search = new URLSearchParams(global.location.search);
    paramsState = {
      courtId: search.get('courtId') || '',
      date: search.get('date') || '',
      start: search.get('start') || search.get('startTime') || '',
      duration: search.get('duration') || '60'
    };

    if (paramsState.courtId) {
      document.getElementById('back-to-court-link').href = `/court.html?id=${encodeURIComponent(paramsState.courtId)}`;
    }

    const durSelect = document.getElementById('booking-duration');
    if (durSelect) {
      if ([...durSelect.options].some((o) => o.value === paramsState.duration)) {
        durSelect.value = paramsState.duration;
      }
      durSelect.addEventListener('change', () => {
        loadQuote(Number(durSelect.value), false);
      });
    }

    await loadQuote(Number(paramsState.duration), !search.has('duration'));
  }

  global.addEventListener('slotify:ready', (ev) => {
    initPage(ev.detail?.user || null);
  });

  global.addEventListener('slotify:langchange', renderQuoteView);
})(window);
