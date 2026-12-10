(function initPaymentPage(global) {
  let activeQuote = null;

  function pickLocalized(quote, base) {
    if (!quote) return '';
    const lang = global.Slotify.i18n.getLanguage();
    return lang === 'ar' ? quote[`${base}Ar`] || quote[base] : quote[base];
  }

  function renderSummary() {
    if (!activeQuote) return;
    const { t } = global.Slotify.i18n;
    const cur = t('booking.currency');

    document.getElementById('pay-court').textContent = `${pickLocalized(activeQuote, 'courtName')} — ${pickLocalized(activeQuote, 'venueName')}`;
    document.getElementById('pay-date').textContent = activeQuote.date;
    document.getElementById('pay-time').textContent = `${activeQuote.startTime} – ${activeQuote.endTime}`;
    document.getElementById('pay-total').textContent = `${activeQuote.totalPrice.toFixed(2)} ${cur}`;
    document.getElementById('pay-deposit').textContent = `${activeQuote.depositAmount.toFixed(2)} ${cur}`;
    document.getElementById('pay-remaining').textContent = `${activeQuote.remainingAmount.toFixed(2)} ${cur}`;
  }

  async function initPage(user) {
    const alertEl = document.getElementById('payment-alert');
    const panelEl = document.getElementById('payment-panel');
    const form = document.getElementById('payment-form');
    const submitBtn = document.getElementById('payment-submit-btn');
    const { api, i18n, validation } = global.Slotify;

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
    const courtId = search.get('courtId') || '';
    const date = search.get('date') || '';
    const startTime = search.get('start') || search.get('startTime') || '';
    const durationMinutes = Number(search.get('duration') || 60);

    const backQs = new URLSearchParams({
      courtId,
      date,
      start: startTime,
      duration: String(durationMinutes)
    });
    document.getElementById('back-to-booking-link').href = `/booking.html?${backQs.toString()}`;

    try {
      const qs = new URLSearchParams({
        courtId,
        date,
        startTime,
        durationMinutes: String(durationMinutes)
      });
      const res = await api.apiRequest(`/api/bookings/quote?${qs.toString()}`);
      activeQuote = res.quote;
      panelEl.classList.remove('hidden');
      renderSummary();
    } catch (err) {
      validation.setAlert(alertEl, 'error', i18n.translateError(err));
      return;
    }

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      validation.setAlert(alertEl, 'info', '');

      const paymentMethod = form.paymentMethod.value;
      const paymentOutcome = form.paymentOutcome.value;

      submitBtn.disabled = true;
      submitBtn.textContent = i18n.t('payment.processing');

      try {
        const created = await api.apiRequest('/api/bookings', {
          method: 'POST',
          body: {
            courtId: Number(courtId),
            date,
            startTime,
            durationMinutes,
            paymentMethod,
            paymentOutcome
          }
        });

        global.location.href = `/receipt.html?id=${encodeURIComponent(created.booking.bookingNumber)}`;
      } catch (err) {
        validation.setAlert(alertEl, 'error', i18n.translateError(err));
        submitBtn.disabled = false;
        submitBtn.textContent = i18n.t('payment.confirmPayBtn');
      }
    });
  }

  global.addEventListener('slotify:ready', (ev) => {
    initPage(ev.detail?.user || null);
  });

  global.addEventListener('slotify:langchange', renderSummary);
})(window);
