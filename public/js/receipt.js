(function initReceiptPage(global) {
  let receiptData = null;

  function pickLocalized(item, base) {
    if (!item) return '';
    const lang = global.Slotify.i18n.getLanguage();
    return lang === 'ar' ? item[`${base}Ar`] || item[base] : item[base];
  }

  function formatMethodLabel(method) {
    const { t } = global.Slotify.i18n;
    const map = {
      CARD: t('payment.methodCard'),
      VODAFONE_CASH: t('payment.methodVodafone'),
      INSTAPAY: t('payment.methodInstapay'),
      FAWRY: t('payment.methodFawry')
    };
    return map[method] || method || '—';
  }

  function renderReceipt() {
    if (!receiptData) return;
    const { t } = global.Slotify.i18n;
    const cur = t('receipt.currency');

    document.getElementById('rec-number').textContent = receiptData.bookingNumber;
    document.getElementById('rec-court').textContent = pickLocalized(receiptData, 'courtName');
    document.getElementById('rec-venue').textContent = `${pickLocalized(receiptData, 'venueName')} — ${pickLocalized(receiptData, 'areaName')}`;
    document.getElementById('rec-date').textContent = receiptData.date;
    document.getElementById('rec-time').textContent = `${receiptData.startTime} – ${receiptData.endTime}`;
    document.getElementById('rec-method').textContent = formatMethodLabel(receiptData.paymentMethod);
    document.getElementById('rec-total').textContent = `${receiptData.totalPrice.toFixed(2)} ${cur}`;
    document.getElementById('rec-deposit').textContent = `${receiptData.depositAmount.toFixed(2)} ${cur}`;
    document.getElementById('rec-remaining').textContent = `${receiptData.remainingAmount.toFixed(2)} ${cur}`;
  }

  async function initPage(user) {
    const alertEl = document.getElementById('receipt-alert');
    const sheetEl = document.getElementById('receipt-sheet');
    const { api, i18n, validation } = global.Slotify;

    if (!user) {
      const next = `${global.location.pathname}${global.location.search}`;
      global.location.href = `/login.html?next=${encodeURIComponent(next)}`;
      return;
    }

    const search = new URLSearchParams(global.location.search);
    const id = search.get('id') || search.get('number') || '';
    if (!id) {
      validation.setAlert(alertEl, 'error', i18n.t('errors.INVALID_BOOKING_ID'));
      return;
    }

    try {
      const res = await api.apiRequest(`/api/bookings/${encodeURIComponent(id)}`);
      receiptData = res.booking;
      sheetEl.classList.remove('hidden');
      renderReceipt();
    } catch (err) {
      validation.setAlert(alertEl, 'error', i18n.translateError(err));
    }

    document.getElementById('print-receipt-btn')?.addEventListener('click', () => {
      global.print();
    });
  }

  global.addEventListener('slotify:ready', (ev) => {
    initPage(ev.detail?.user || null);
  });

  global.addEventListener('slotify:langchange', renderReceipt);
})(window);
