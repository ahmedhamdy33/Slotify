(function initCourtDetailsPage(global) {
  let courtData = null;
  let availabilityDays = [];
  let activeDayIndex = 0;
  let selectedSlot = null;

  function pickLocalized(item, field = 'name') {
    if (!item) return '';
    const lang = global.Slotify.i18n.getLanguage();
    const arField = `${field}Ar`;
    return lang === 'ar' ? item[arField] || item[field] : item[field];
  }

  /**
   * Format YYYY-MM-DD into a short localized weekday name in Africa/Cairo.
   */
  function formatWeekday(dateStr) {
    const lang = global.Slotify.i18n.getLanguage();
    const [y, m, d] = dateStr.split('-').map(Number);
    const utcNoon = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
    return new Intl.DateTimeFormat(lang === 'ar' ? 'ar-EG' : 'en-US', {
      weekday: 'short',
      timeZone: 'Africa/Cairo'
    }).format(utcNoon);
  }

  function renderCourtHeader() {
    if (!courtData) return;
    const { t } = global.Slotify.i18n;

    document.getElementById('court-name').textContent = pickLocalized(courtData, 'name');
    document.getElementById('court-sport-badge').textContent = pickLocalized(courtData.sport, 'name');

    const ratingBadge = document.getElementById('court-rating-badge');
    if (courtData.averageRating !== null && courtData.reviewCount > 0) {
      ratingBadge.textContent = `★ ${courtData.averageRating.toFixed(1)} (${courtData.reviewCount})`;
    } else {
      ratingBadge.textContent = t('court.noReviewsYet');
    }

    document.getElementById('court-price-box').textContent = `${courtData.pricePerHour} ${t('court.perHour')}`;
    document.getElementById('court-area-value').textContent = `${pickLocalized(courtData.area, 'name')} — ${pickLocalized(courtData.area, 'city')}`;
    document.getElementById('court-address-value').textContent = `${pickLocalized(courtData.venue, 'name')}، ${courtData.venue.address}`;
    document.getElementById('court-hours-value').textContent = `${courtData.openTime} – ${courtData.closeTime}`;
  }

  function renderDayTabs() {
    const tabsEl = document.getElementById('availability-day-tabs');
    if (!tabsEl) return;
    tabsEl.innerHTML = '';

    availabilityDays.forEach((day, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `day-tab${idx === activeDayIndex ? ' is-active' : ''}`;
      btn.setAttribute('role', 'tab');
      btn.setAttribute('aria-selected', String(idx === activeDayIndex));
      btn.dataset.date = day.date;

      const labelEl = document.createElement('span');
      labelEl.className = 'day-tab-label';
      labelEl.textContent = formatWeekday(day.date);

      const dateEl = document.createElement('span');
      dateEl.className = 'day-tab-date';
      dateEl.textContent = day.date.slice(5);

      btn.appendChild(labelEl);
      btn.appendChild(dateEl);

      btn.addEventListener('click', () => {
        activeDayIndex = idx;
        selectedSlot = null;
        renderDayTabs();
        renderSlotsMatrix();
        renderSelectionBar();
      });

      tabsEl.appendChild(btn);
    });
  }

  function renderSlotsMatrix() {
    const matrixEl = document.getElementById('availability-slots');
    if (!matrixEl) return;
    matrixEl.innerHTML = '';

    const day = availabilityDays[activeDayIndex];
    if (!day) return;

    const { t } = global.Slotify.i18n;
    const statusMap = {
      AVAILABLE: t('court.statusAvailable'),
      BOOKED: t('court.statusBooked'),
      CLOSED: t('court.statusClosed')
    };

    for (const slot of day.slots) {
      const btn = document.createElement('button');
      btn.type = 'button';
      const isSelected =
        selectedSlot && selectedSlot.date === day.date && selectedSlot.startTime === slot.startTime;

      btn.className = `slot-btn slot-btn--${slot.status}${isSelected ? ' is-selected' : ''}`;
      btn.dataset.status = slot.status;
      btn.dataset.date = day.date;
      btn.dataset.start = slot.startTime;
      btn.dataset.end = slot.endTime;

      if (slot.status !== 'AVAILABLE') {
        btn.disabled = true;
      }

      const timeEl = document.createElement('span');
      timeEl.className = 'slot-btn-time';
      timeEl.textContent = `${slot.startTime} – ${slot.endTime}`;

      const stateEl = document.createElement('span');
      stateEl.className = 'slot-btn-status';
      stateEl.textContent = statusMap[slot.status] || slot.status;

      btn.appendChild(timeEl);
      btn.appendChild(stateEl);

      if (slot.status === 'AVAILABLE') {
        btn.addEventListener('click', () => {
          selectedSlot = { date: day.date, ...slot };
          renderSlotsMatrix();
          renderSelectionBar();
        });
      }

      matrixEl.appendChild(btn);
    }
  }

  /**
   * Render booking action bar when an AVAILABLE slot is selected.
   * Sends Guests directly to Login or Register per SRS rule.
   */
  function renderSelectionBar() {
    const bar = document.getElementById('slot-selection-bar');
    if (!bar) return;

    if (!selectedSlot) {
      bar.className = 'slot-selection-bar hidden';
      bar.innerHTML = '';
      return;
    }

    const { t } = global.Slotify.i18n;
    const user = global.Slotify.currentUser;
    bar.className = 'slot-selection-bar';
    bar.innerHTML = '';

    const summary = document.createElement('div');
    summary.className = 'tabular';
    const labelStrong = document.createElement('strong');
    labelStrong.textContent = `${t('court.selectedSlotLabel')} `;
    const valSpan = document.createElement('span');
    valSpan.textContent = `${selectedSlot.date} (${selectedSlot.startTime} – ${selectedSlot.endTime})`;
    summary.appendChild(labelStrong);
    summary.appendChild(valSpan);
    bar.appendChild(summary);

    const actions = document.createElement('div');
    actions.className = 'filter-actions';
    actions.style.marginTop = '0';

    if (!user) {
      const promptSpan = document.createElement('span');
      promptSpan.textContent = t('court.guestPrompt');

      const nextPath = `/court.html?id=${encodeURIComponent(courtData.id)}`;
      const loginLink = document.createElement('a');
      loginLink.className = 'btn btn--primary';
      loginLink.href = `/login.html?next=${encodeURIComponent(nextPath)}`;
      loginLink.textContent = t('court.guestLoginBtn');

      const regLink = document.createElement('a');
      regLink.className = 'btn btn--outline';
      regLink.href = '/register.html';
      regLink.textContent = t('court.guestRegisterBtn');

      actions.appendChild(promptSpan);
      actions.appendChild(loginLink);
      actions.appendChild(regLink);
    } else {
      const bookLink = document.createElement('a');
      bookLink.className = 'btn btn--primary';
      bookLink.href = `/booking.html?courtId=${encodeURIComponent(courtData.id)}&date=${encodeURIComponent(selectedSlot.date)}&start=${encodeURIComponent(selectedSlot.startTime)}`;
      bookLink.textContent = t('court.bookCta');
      actions.appendChild(bookLink);
    }

    bar.appendChild(actions);
  }

  function renderReviews() {
    const listEl = document.getElementById('court-reviews-list');
    if (!listEl || !courtData) return;
    const { t } = global.Slotify.i18n;
    listEl.innerHTML = '';

    const reviews = Array.isArray(courtData.reviews) ? courtData.reviews : [];
    if (reviews.length === 0) {
      const empty = document.createElement('p');
      empty.className = 'section-sub';
      empty.textContent = t('court.reviewsEmpty');
      listEl.appendChild(empty);
      return;
    }

    for (const r of reviews) {
      const item = document.createElement('div');
      item.className = 'review-item';

      const head = document.createElement('div');
      head.className = 'review-head';

      const author = document.createElement('span');
      author.textContent = r.playerName;

      const stars = document.createElement('span');
      stars.className = 'tag tag--rating tabular';
      stars.textContent = `★ ${r.rating} / 5`;

      head.appendChild(author);
      head.appendChild(stars);
      item.appendChild(head);

      if (r.comment) {
        const body = document.createElement('p');
        body.style.margin = '0';
        body.textContent = r.comment;
        item.appendChild(body);
      }

      listEl.appendChild(item);
    }
  }

  function renderAll() {
    if (!courtData) return;
    renderCourtHeader();
    renderDayTabs();
    renderSlotsMatrix();
    renderSelectionBar();
    renderReviews();
  }

  async function loadCourtPage() {
    const alertEl = document.getElementById('court-alert');
    const bodyEl = document.getElementById('court-body');
    const { api, i18n, validation } = global.Slotify;

    const params = new URLSearchParams(global.location.search);
    const courtId = params.get('id');
    if (!courtId || !/^\d+$/.test(courtId)) {
      validation.setAlert(alertEl, 'error', i18n.t('court.notFound'));
      return;
    }

    try {
      const [detailRes, availRes] = await Promise.all([
        api.apiRequest(`/api/courts/${encodeURIComponent(courtId)}`),
        api.apiRequest(`/api/courts/${encodeURIComponent(courtId)}/availability`)
      ]);

      courtData = detailRes.court;
      availabilityDays = availRes.days || [];
      activeDayIndex = 0;

      bodyEl.classList.remove('hidden');
      renderAll();
    } catch (err) {
      validation.setAlert(alertEl, 'error', i18n.translateError(err));
    }
  }

  global.addEventListener('slotify:ready', loadCourtPage);
  global.addEventListener('slotify:langchange', renderAll);
})(window);
