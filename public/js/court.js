(function initCourtDetailsPage(global) {
  let courtData = null;
  let availabilityDays = [];
  let activeDayIndex = 0;
  let selection = null;
  let rangeErrorKey = null;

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

  function renderRangeError() {
    const errEl = document.getElementById('slot-range-error');
    if (!errEl) return;
    if (!rangeErrorKey) {
      errEl.className = 'alert alert--error hidden';
      errEl.textContent = '';
      return;
    }
    errEl.className = 'alert alert--error';
    errEl.textContent = global.Slotify.i18n.t(rangeErrorKey);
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
        selection = null;
        rangeErrorKey = null;
        renderDayTabs();
        renderRangeError();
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
    const { isSlotSelectable, updateSlotSelection } = global.Slotify.slotSelection;
    const nowMs = Date.now();

    day.slots.forEach((slot, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';

      const selectable = isSlotSelectable(slot, nowMs);
      const isSelected = Boolean(
        selection && idx >= selection.startIndex && idx <= selection.endIndex && selectable
      );

      let visualState = slot.status;
      let statusLabel = t(`court.status${slot.status === 'AVAILABLE' ? 'Available' : slot.status === 'BOOKED' ? 'Booked' : 'Closed'}`);
      if (slot.status === 'AVAILABLE' && !selectable) {
        visualState = 'DISABLED';
        statusLabel = t('court.pastOrSoon');
      }

      btn.className = `slot-btn slot-btn--${visualState}${isSelected ? ' is-selected' : ''}`;
      btn.dataset.status = slot.status;
      btn.dataset.selectable = String(selectable);
      btn.dataset.date = day.date;
      btn.dataset.start = slot.startTime;
      btn.dataset.end = slot.endTime;

      if (!selectable) {
        btn.disabled = true;
      } else {
        btn.setAttribute('aria-pressed', String(isSelected));
      }

      const timeEl = document.createElement('span');
      timeEl.className = 'slot-btn-time tabular';
      timeEl.setAttribute('dir', 'ltr');
      timeEl.textContent = `${slot.startTime} – ${slot.endTime}`;

      const stateEl = document.createElement('span');
      stateEl.className = 'slot-btn-status';
      stateEl.textContent = statusLabel;

      btn.appendChild(timeEl);
      btn.appendChild(stateEl);

      if (selectable) {
        btn.addEventListener('click', () => {
          const outcome = updateSlotSelection(day.slots, selection, idx, Date.now());
          selection = outcome.selection;
          rangeErrorKey = outcome.errorCode === 'RANGE_NOT_CONTIGUOUS' ? 'court.rangeGapError' : null;
          renderRangeError();
          renderSlotsMatrix();
          renderSelectionBar();
        });
      }

      matrixEl.appendChild(btn);
    });
  }

  /**
   * Render summary bar (date, start - end, duration, total price, 15% deposit)
   * and "Continue to booking" button (disabled until a selection exists).
   */
  function renderSelectionBar() {
    const bar = document.getElementById('slot-selection-bar');
    if (!bar || !courtData) return;

    const { t } = global.Slotify.i18n;
    const { computeSelectionSummary } = global.Slotify.slotSelection;
    const day = availabilityDays[activeDayIndex];
    const summary = day ? computeSelectionSummary(day.slots, selection, courtData.pricePerHour) : null;

    bar.className = 'slot-selection-bar';
    bar.innerHTML = '';

    if (!summary) {
      const prompt = document.createElement('p');
      prompt.className = 'section-sub';
      prompt.style.margin = '0';
      prompt.textContent = t('court.selectPrompt');

      const btn = document.createElement('button');
      btn.id = 'continue-booking-btn';
      btn.type = 'button';
      btn.className = 'btn btn--primary';
      btn.disabled = true;
      btn.textContent = t('court.bookCta');

      bar.appendChild(prompt);
      bar.appendChild(btn);
      return;
    }

    const cur = t('court.currency');
    const metrics = document.createElement('div');
    metrics.className = 'summary-metrics tabular';

    function appendMetric(label, value, isLtr = false) {
      const item = document.createElement('div');
      item.className = 'summary-metric';
      const lbl = document.createElement('span');
      lbl.className = 'summary-metric-label';
      lbl.textContent = label;
      const val = document.createElement('strong');
      val.className = 'summary-metric-value';
      if (isLtr) val.setAttribute('dir', 'ltr');
      val.textContent = value;
      item.appendChild(lbl);
      item.appendChild(val);
      metrics.appendChild(item);
    }

    appendMetric(t('court.summaryDate'), day.date, true);
    appendMetric(t('court.summaryTime'), `${summary.startTime} – ${summary.endTime}`, true);
    appendMetric(t('court.summaryDuration'), `${summary.durationMinutes} ${t('court.summaryMinutes')}`);
    appendMetric(t('court.summaryTotal'), `${summary.totalPrice.toFixed(2)} ${cur}`);
    appendMetric(t('court.summaryDeposit'), `${summary.depositAmount.toFixed(2)} ${cur}`);

    bar.appendChild(metrics);

    const actions = document.createElement('div');
    actions.className = 'filter-actions';
    actions.style.marginTop = '0';

    const continueBtn = document.createElement('button');
    continueBtn.id = 'continue-booking-btn';
    continueBtn.type = 'button';
    continueBtn.className = 'btn btn--primary';
    continueBtn.textContent = t('court.bookCta');
    continueBtn.addEventListener('click', () => {
      const qs = new URLSearchParams({
        date: day.date,
        start: summary.startTime,
        duration: String(summary.durationMinutes)
      });
      global.location.href = `/booking.html?courtId=${encodeURIComponent(courtData.id)}&${qs.toString()}`;
    });

    actions.appendChild(continueBtn);

    if (!global.Slotify.currentUser) {
      const guestNote = document.createElement('span');
      guestNote.className = 'field-hint';
      guestNote.textContent = t('court.guestPrompt');
      actions.appendChild(guestNote);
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
    renderRangeError();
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
      selection = null;
      rangeErrorKey = null;

      bodyEl.classList.remove('hidden');
      renderAll();
    } catch (err) {
      validation.setAlert(alertEl, 'error', i18n.translateError(err));
    }
  }

  global.addEventListener('slotify:ready', loadCourtPage);
  global.addEventListener('slotify:langchange', renderAll);
})(window);
