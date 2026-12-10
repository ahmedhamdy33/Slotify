(function initMyBookingsPage(global) {
  let upcomingList = [];
  let pastList = [];
  let confirmingCancelId = null;

  function pickLocalized(item, base) {
    if (!item) return '';
    const lang = global.Slotify.i18n.getLanguage();
    return lang === 'ar' ? item[`${base}Ar`] || item[base] : item[base];
  }

  /**
   * Build a single booking row for either upcoming or past history lists.
   */
  function buildBookingRow(booking, allowCancel) {
    const { i18n, api, validation } = global.Slotify;
    const { t } = i18n;
    const cur = t('myBookings.currency');
    const alertEl = document.getElementById('my-bookings-alert');

    const row = document.createElement('div');
    row.className = 'court-row';
    row.dataset.bookingNumber = booking.bookingNumber;
    row.dataset.status = booking.status;

    const main = document.createElement('div');
    main.className = 'court-row-main';

    const title = document.createElement('div');
    title.className = 'court-row-name';
    title.textContent = `${pickLocalized(booking, 'courtName')} — ${pickLocalized(booking, 'venueName')}`;

    const sub = document.createElement('div');
    sub.className = 'court-row-venue tabular';
    sub.textContent = `${booking.date} | ${booking.startTime} – ${booking.endTime} | ${t('myBookings.bookingNumber')} ${booking.bookingNumber}`;

    const badges = document.createElement('div');
    badges.className = 'court-badges tabular';

    const statusTag = document.createElement('span');
    statusTag.className = `tag status-tag--${booking.status}`;
    statusTag.textContent = t(`myBookings.status.${booking.status}`);

    const depositTag = document.createElement('span');
    depositTag.className = 'tag';
    depositTag.textContent = `${t('myBookings.depositLabel')} ${booking.depositAmount.toFixed(2)} ${cur} (${t(`myBookings.depositStatus.${booking.depositStatus}`)})`;

    const totalTag = document.createElement('span');
    totalTag.className = 'tag';
    totalTag.textContent = `${t('myBookings.totalLabel')} ${booking.totalPrice.toFixed(2)} ${cur}`;

    badges.appendChild(statusTag);
    badges.appendChild(depositTag);
    badges.appendChild(totalTag);

    if (booking.fineAmount > 0) {
      const fineTag = document.createElement('span');
      fineTag.className = 'tag status-tag--NO_SHOW';
      fineTag.textContent = `${t('myBookings.fineLabel')} ${booking.fineAmount.toFixed(2)} ${cur}`;
      badges.appendChild(fineTag);
    }

    main.appendChild(title);
    main.appendChild(sub);
    main.appendChild(badges);

    const actions = document.createElement('div');
    actions.className = 'booking-actions';

    const receiptLink = document.createElement('a');
    receiptLink.className = 'btn btn--outline';
    receiptLink.href = `/receipt.html?id=${encodeURIComponent(booking.bookingNumber)}`;
    receiptLink.textContent = t('myBookings.receiptBtn');
    actions.appendChild(receiptLink);

    if (allowCancel && booking.canCancel) {
      if (confirmingCancelId === booking.id) {
        const confirmBtn = document.createElement('button');
        confirmBtn.type = 'button';
        confirmBtn.className = 'btn btn--danger';
        confirmBtn.textContent = booking.willReturnDeposit
          ? t('myBookings.confirmCancelReturn')
          : t('myBookings.confirmCancelForfeit');

        const keepBtn = document.createElement('button');
        keepBtn.type = 'button';
        keepBtn.className = 'btn btn--outline';
        keepBtn.textContent = t('myBookings.keepBookingBtn');
        keepBtn.addEventListener('click', () => {
          confirmingCancelId = null;
          renderLists();
        });

        confirmBtn.addEventListener('click', async () => {
          confirmBtn.disabled = true;
          keepBtn.disabled = true;
          confirmBtn.textContent = t('myBookings.cancelling');

          try {
            const res = await api.apiRequest(
              `/api/bookings/${encodeURIComponent(booking.id)}/cancel`,
              { method: 'POST' }
            );
            confirmingCancelId = null;
            const msgKey =
              res.booking.depositStatus === 'RETURNED'
                ? 'myBookings.cancelledReturnMsg'
                : 'myBookings.cancelledForfeitMsg';
            validation.setAlert(alertEl, 'success', t(msgKey));
            await fetchMyBookings();
          } catch (err) {
            confirmingCancelId = null;
            validation.setAlert(alertEl, 'error', i18n.translateError(err));
            await fetchMyBookings();
          }
        });

        actions.appendChild(confirmBtn);
        actions.appendChild(keepBtn);
      } else {
        const cancelBtn = document.createElement('button');
        cancelBtn.type = 'button';
        cancelBtn.className = 'btn btn--danger';
        cancelBtn.textContent = t('myBookings.cancelBtn');
        cancelBtn.addEventListener('click', () => {
          confirmingCancelId = booking.id;
          renderLists();
        });
        actions.appendChild(cancelBtn);
      }
    }

    row.appendChild(main);
    row.appendChild(actions);
    return row;
  }

  function renderLists() {
    const upcomingEl = document.getElementById('upcoming-bookings-list');
    const pastEl = document.getElementById('past-bookings-list');
    if (!upcomingEl || !pastEl) return;

    const { t } = global.Slotify.i18n;
    upcomingEl.innerHTML = '';
    pastEl.innerHTML = '';

    if (upcomingList.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'court-row';
      empty.textContent = t('myBookings.upcomingEmpty');
      upcomingEl.appendChild(empty);
    } else {
      for (const b of upcomingList) {
        upcomingEl.appendChild(buildBookingRow(b, true));
      }
    }

    if (pastList.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'court-row';
      empty.textContent = t('myBookings.pastEmpty');
      pastEl.appendChild(empty);
    } else {
      for (const b of pastList) {
        pastEl.appendChild(buildBookingRow(b, false));
      }
    }
  }

  async function fetchMyBookings() {
    const alertEl = document.getElementById('my-bookings-alert');
    const contentEl = document.getElementById('my-bookings-content');
    const { api, i18n, validation } = global.Slotify;

    try {
      const res = await api.apiRequest('/api/bookings');
      upcomingList = Array.isArray(res.upcoming) ? res.upcoming : [];
      pastList = Array.isArray(res.past) ? res.past : [];
      contentEl.classList.remove('hidden');
      renderLists();
    } catch (err) {
      validation.setAlert(alertEl, 'error', i18n.translateError(err));
    }
  }

  async function initPage(user) {
    const alertEl = document.getElementById('my-bookings-alert');
    const { i18n, validation } = global.Slotify;

    if (!user) {
      global.location.href = `/login.html?next=${encodeURIComponent('/my-bookings.html')}`;
      return;
    }

    if (user.role !== 'PLAYER') {
      validation.setAlert(alertEl, 'error', i18n.t('myBookings.playerOnly'));
      return;
    }

    await fetchMyBookings();
  }

  global.addEventListener('slotify:ready', (ev) => {
    initPage(ev.detail?.user || null);
  });

  global.addEventListener('slotify:langchange', renderLists);
})(window);
