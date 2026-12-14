(function initSearchPage(global) {
  let sportsCatalog = [];
  let areasCatalog = [];
  let currentCourts = [];

  /**
   * Pick Arabic or English label from a bilingual API record.
   */
  function pickLocalized(item, field = 'name') {
    if (!item) return '';
    const lang = global.Slotify.i18n.getLanguage();
    const arField = `${field}Ar`;
    return lang === 'ar' ? item[arField] || item[field] : item[field];
  }

  /**
   * Populate Sport and Area <select> options from database catalog endpoints (NFR-16).
   */
  function renderCatalogOptions(selectedSport, selectedArea, selectedDate) {
    const { t, getUpcomingCairoDays } = global.Slotify.i18n;
    const sportSelect = document.getElementById('filter-sport');
    const areaSelect = document.getElementById('filter-area');
    const dateSelect = document.getElementById('filter-date');
    if (!sportSelect || !areaSelect) return;

    const currentSport = selectedSport !== undefined ? selectedSport : sportSelect.value;
    const currentArea = selectedArea !== undefined ? selectedArea : areaSelect.value;
    const currentDate = selectedDate !== undefined ? selectedDate : (dateSelect ? dateSelect.value : '');

    sportSelect.innerHTML = '';
    const allSportOpt = document.createElement('option');
    allSportOpt.value = 'all';
    allSportOpt.textContent = t('search.allSports');
    sportSelect.appendChild(allSportOpt);

    for (const s of sportsCatalog) {
      const opt = document.createElement('option');
      opt.value = s.slug;
      opt.textContent = pickLocalized(s, 'name');
      sportSelect.appendChild(opt);
    }
    if ([...sportSelect.options].some((o) => o.value === currentSport)) {
      sportSelect.value = currentSport;
    }

    areaSelect.innerHTML = '';
    const allAreaOpt = document.createElement('option');
    allAreaOpt.value = 'all';
    allAreaOpt.textContent = t('search.allAreas');
    areaSelect.appendChild(allAreaOpt);

    for (const a of areasCatalog) {
      const opt = document.createElement('option');
      opt.value = String(a.id);
      opt.textContent = `${pickLocalized(a, 'name')} — ${pickLocalized(a, 'city')}`;
      areaSelect.appendChild(opt);
    }
    if ([...areaSelect.options].some((o) => o.value === String(currentArea))) {
      areaSelect.value = String(currentArea);
    }

    if (dateSelect) {
      dateSelect.innerHTML = '';
      const anyOpt = document.createElement('option');
      anyOpt.value = '';
      anyOpt.textContent = t('search.anyDay');
      dateSelect.appendChild(anyOpt);

      for (const day of getUpcomingCairoDays(7)) {
        const opt = document.createElement('option');
        opt.value = day.value;
        opt.textContent = day.label;
        dateSelect.appendChild(opt);
      }

      if (currentDate && ![...dateSelect.options].some((o) => o.value === currentDate)) {
        const customOpt = document.createElement('option');
        customOpt.value = currentDate;
        customOpt.textContent = currentDate;
        dateSelect.appendChild(customOpt);
      }
      dateSelect.value = currentDate || '';
    }
  }

  /**
   * Render court search result rows in the court-line timetable.
   */
  function renderCourtResults() {
    const container = document.getElementById('search-results');
    const countEl = document.getElementById('results-count');
    if (!container || !countEl) return;

    const { t } = global.Slotify.i18n;
    countEl.textContent = String(currentCourts.length);
    container.innerHTML = '';

    if (currentCourts.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'court-row';
      empty.textContent = t('search.noResults');
      container.appendChild(empty);
      return;
    }

    for (const court of currentCourts) {
      const row = document.createElement('div');
      row.className = 'court-row';

      const main = document.createElement('div');
      main.className = 'court-row-main';

      const title = document.createElement('div');
      title.className = 'court-row-name';
      title.textContent = pickLocalized(court, 'name');

      const venueLine = document.createElement('div');
      venueLine.className = 'court-row-venue';
      venueLine.textContent = `${pickLocalized(court.venue, 'name')} — ${pickLocalized(court.area, 'name')} (${pickLocalized(court.area, 'city')})`;

      const badges = document.createElement('div');
      badges.className = 'court-badges';

      const sportTag = document.createElement('span');
      sportTag.className = 'tag tag--sport';
      sportTag.textContent = pickLocalized(court.sport, 'name');

      const ratingTag = document.createElement('span');
      ratingTag.className = 'tag tag--rating tabular';
      if (court.averageRating !== null && court.reviewCount > 0) {
        ratingTag.textContent = `★ ${court.averageRating.toFixed(1)} (${court.reviewCount} ${t('search.reviewsCount')})`;
      } else {
        ratingTag.textContent = t('search.newRating');
      }

      badges.appendChild(sportTag);
      badges.appendChild(ratingTag);
      main.appendChild(title);
      main.appendChild(venueLine);
      main.appendChild(badges);

      const meta = document.createElement('div');
      meta.className = 'court-row-meta tabular';

      const hours = document.createElement('span');
      hours.className = 'court-hours';
      hours.textContent = `${t('search.hoursLabel')} ${court.openTime} – ${court.closeTime}`;

      const price = document.createElement('span');
      price.className = 'court-price';
      price.textContent = `${court.pricePerHour} ${t('search.perHour')}`;

      const detailsLink = document.createElement('a');
      detailsLink.className = 'btn btn--dark';
      detailsLink.href = `/court.html?id=${encodeURIComponent(court.id)}`;
      detailsLink.textContent = t('search.viewAvailability');

      meta.appendChild(hours);
      meta.appendChild(price);
      meta.appendChild(detailsLink);

      row.appendChild(main);
      row.appendChild(meta);
      container.appendChild(row);
    }
  }

  /**
   * Fetch filtered courts from GET /api/courts and sync query string.
   */
  async function fetchCourts() {
    const form = document.getElementById('courts-filter-form');
    const alertEl = document.getElementById('search-alert');
    const container = document.getElementById('search-results');
    if (!form || !container) return;

    const { api, i18n, validation } = global.Slotify;
    validation.setAlert(alertEl, 'info', '');

    const sport = form.sport.value;
    const area = form.area.value;
    const minPrice = form.minPrice.value.trim();
    const maxPrice = form.maxPrice.value.trim();
    const minRating = form.minRating.value;
    const dateVal = form.date ? form.date.value.trim() : '';

    if (minPrice !== '' && maxPrice !== '' && Number(minPrice) > Number(maxPrice)) {
      validation.setAlert(alertEl, 'error', i18n.t('errors.INVALID_PRICE_RANGE'));
      return;
    }

    const qs = new URLSearchParams();
    if (sport && sport !== 'all') qs.set('sport', sport);
    if (area && area !== 'all') qs.set('area', area);
    if (minPrice !== '') qs.set('minPrice', minPrice);
    if (maxPrice !== '') qs.set('maxPrice', maxPrice);
    if (minRating !== '') qs.set('minRating', minRating);
    if (dateVal !== '') qs.set('date', dateVal);

    const newUrl = qs.toString() ? `${global.location.pathname}?${qs.toString()}` : global.location.pathname;
    global.history.replaceState(null, '', newUrl);

    try {
      const res = await api.apiRequest(`/api/courts?${qs.toString()}`);
      currentCourts = Array.isArray(res.courts) ? res.courts : [];
      renderCourtResults();
    } catch (err) {
      validation.setAlert(alertEl, 'error', i18n.translateError(err));
    }
  }

  async function initPage() {
    const form = document.getElementById('courts-filter-form');
    if (!form) return;

    const { api } = global.Slotify;
    const urlParams = new URLSearchParams(global.location.search);

    const [sportsRes, areasRes] = await Promise.all([
      api.apiRequest('/api/sports'),
      api.apiRequest('/api/areas')
    ]);
    sportsCatalog = sportsRes.sports || [];
    areasCatalog = areasRes.areas || [];

    const initialSport = urlParams.get('sport') || 'all';
    const initialArea = urlParams.get('area') || 'all';
    const initialDate = urlParams.get('date') || '';
    renderCatalogOptions(initialSport, initialArea, initialDate);

    if (urlParams.get('minPrice')) form.minPrice.value = urlParams.get('minPrice');
    if (urlParams.get('maxPrice')) form.maxPrice.value = urlParams.get('maxPrice');
    if (urlParams.get('minRating')) form.minRating.value = urlParams.get('minRating');

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      fetchCourts();
    });

    document.getElementById('filter-reset-btn')?.addEventListener('click', () => {
      form.reset();
      renderCatalogOptions('all', 'all', '');
      fetchCourts();
    });

    await fetchCourts();
  }

  global.addEventListener('slotify:ready', () => {
    initPage();
  });

  global.addEventListener('slotify:langchange', () => {
    renderCatalogOptions();
    renderCourtResults();
  });
})(window);
