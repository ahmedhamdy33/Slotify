(function initHomePage(global) {
  let selectedSport = 'all';
  let sportsCatalog = [];
  let areasCatalog = [];
  let liveCourts = [];

  const PREVIEW_SLOTS = [
    { time: '18:30', state: 'booked', key: 'home.slotBooked' },
    { time: '19:00', state: 'available', key: 'home.slotAvailable' },
    { time: '19:30', state: 'available', key: 'home.slotAvailable' },
    { time: '20:00', state: 'closed', key: 'home.slotClosed' },
    { time: '20:30', state: 'available', key: 'home.slotAvailable' },
    { time: '21:00', state: 'booked', key: 'home.slotBooked' }
  ];

  function pickLocalized(item, field = 'name') {
    if (!item) return '';
    const lang = global.Slotify.i18n.getLanguage();
    const arField = `${field}Ar`;
    return lang === 'ar' ? item[arField] || item[field] : item[field];
  }

  /**
   * Populate hero Sport and Area dropdowns from database catalog (NFR-16).
   */
  function renderHeroFilters() {
    const sportSelect = document.getElementById('search-sport');
    const areaSelect = document.getElementById('search-area');
    if (!sportSelect || !areaSelect) return;

    const { t } = global.Slotify.i18n;
    const prevSport = sportSelect.value || 'all';
    const prevArea = areaSelect.value || 'all';

    sportSelect.innerHTML = '';
    const allSport = document.createElement('option');
    allSport.value = 'all';
    allSport.textContent = t('home.searchAllSports');
    sportSelect.appendChild(allSport);

    for (const s of sportsCatalog) {
      const opt = document.createElement('option');
      opt.value = s.slug;
      opt.textContent = pickLocalized(s, 'name');
      sportSelect.appendChild(opt);
    }
    if ([...sportSelect.options].some((o) => o.value === prevSport)) {
      sportSelect.value = prevSport;
    }

    areaSelect.innerHTML = '';
    const allArea = document.createElement('option');
    allArea.value = 'all';
    allArea.textContent = t('home.searchAllAreas');
    areaSelect.appendChild(allArea);

    for (const a of areasCatalog) {
      const opt = document.createElement('option');
      opt.value = String(a.id);
      opt.textContent = `${pickLocalized(a, 'name')} — ${pickLocalized(a, 'city')}`;
      areaSelect.appendChild(opt);
    }
    if ([...areaSelect.options].some((o) => o.value === prevArea)) {
      areaSelect.value = prevArea;
    }

    const dateSelect = document.getElementById('search-date');
    if (dateSelect) {
      const prevDate = dateSelect.value;
      const upcomingDays = global.Slotify.i18n.getUpcomingCairoDays(7);
      dateSelect.innerHTML = '';
      for (const day of upcomingDays) {
        const opt = document.createElement('option');
        opt.value = day.value;
        opt.textContent = day.label;
        dateSelect.appendChild(opt);
      }
      if ([...dateSelect.options].some((o) => o.value === prevDate)) {
        dateSelect.value = prevDate;
      }
    }
  }

  /**
   * Render the Tonight's Scoreboard 30-minute preview slots.
   */
  function renderScoreboardSlots() {
    const container = document.getElementById('scoreboard-slots');
    if (!container) return;
    const { t } = global.Slotify.i18n;
    container.innerHTML = '';

    for (const slot of PREVIEW_SLOTS) {
      const cell = document.createElement('div');
      cell.className = `slot-cell slot-cell--${slot.state}`;

      const timeEl = document.createElement('div');
      timeEl.className = 'slot-time';
      timeEl.textContent = slot.time;

      const stateEl = document.createElement('div');
      stateEl.className = 'slot-state';
      stateEl.textContent = t(slot.key);

      cell.appendChild(timeEl);
      cell.appendChild(stateEl);
      container.appendChild(cell);
    }
  }

  /**
   * Render sport filter tabs above the home court timetable.
   */
  function renderSportTabs() {
    const tabsContainer = document.getElementById('sport-tabs');
    if (!tabsContainer) return;
    const { t } = global.Slotify.i18n;
    tabsContainer.innerHTML = '';

    const tabs = [{ slug: 'all', label: t('home.sportsList.all') }];
    for (const s of sportsCatalog) {
      tabs.push({ slug: s.slug, label: pickLocalized(s, 'name') });
    }

    for (const tab of tabs) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `sport-tab${selectedSport === tab.slug ? ' is-active' : ''}`;
      btn.setAttribute('role', 'tab');
      btn.setAttribute('aria-selected', String(selectedSport === tab.slug));
      btn.textContent = tab.label;
      btn.addEventListener('click', () => {
        selectedSport = tab.slug;
        renderSportTabs();
        renderTimetable();
      });
      tabsContainer.appendChild(btn);
    }
  }

  /**
   * Render live approved courts in the home timetable filtered by selected sport.
   */
  function renderTimetable() {
    const list = document.getElementById('court-timetable');
    if (!list) return;
    const { t } = global.Slotify.i18n;

    const filtered =
      selectedSport === 'all'
        ? liveCourts
        : liveCourts.filter((court) => court.sport.slug === selectedSport);

    list.innerHTML = '';

    if (filtered.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'court-row';
      empty.textContent = t('home.noMatches');
      list.appendChild(empty);
      return;
    }

    for (const court of filtered) {
      const row = document.createElement('div');
      row.className = 'court-row';

      const main = document.createElement('div');
      main.className = 'court-row-main';

      const nameEl = document.createElement('div');
      nameEl.className = 'court-row-name';
      nameEl.textContent = pickLocalized(court, 'name');

      const venueEl = document.createElement('div');
      venueEl.className = 'court-row-venue';
      venueEl.textContent = `${pickLocalized(court.venue, 'name')} — ${pickLocalized(court.area, 'name')}`;

      main.appendChild(nameEl);
      main.appendChild(venueEl);

      const meta = document.createElement('div');
      meta.className = 'court-row-meta tabular';

      const hoursEl = document.createElement('span');
      hoursEl.className = 'court-hours';
      hoursEl.textContent = `${court.openTime} – ${court.closeTime}`;

      const priceEl = document.createElement('span');
      priceEl.className = 'court-price';
      priceEl.textContent = `${court.pricePerHour} ${t('search.perHour')}`;

      const bookLink = document.createElement('a');
      bookLink.className = 'btn btn--dark';
      bookLink.href = `/court.html?id=${encodeURIComponent(court.id)}`;
      bookLink.textContent = t('home.bookSlotBtn');

      meta.appendChild(hoursEl);
      meta.appendChild(priceEl);
      meta.appendChild(bookLink);

      row.appendChild(main);
      row.appendChild(meta);
      list.appendChild(row);
    }
  }

  /**
   * Navigate to /search.html with selected sport, area, and date filters.
   */
  function bindSearchForm() {
    const form = document.getElementById('home-search-form');
    if (!form) return;

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const sport = document.getElementById('search-sport')?.value || 'all';
      const area = document.getElementById('search-area')?.value || 'all';
      const dateVal = document.getElementById('search-date')?.value || '';
      const qs = new URLSearchParams();
      if (sport !== 'all') qs.set('sport', sport);
      if (area !== 'all') qs.set('area', area);
      if (dateVal) qs.set('date', dateVal);
      global.location.href = qs.toString() ? `/search.html?${qs.toString()}` : '/search.html';
    });
  }

  function renderAll() {
    renderHeroFilters();
    renderScoreboardSlots();
    renderSportTabs();
    renderTimetable();
  }

  async function bootHome() {
    bindSearchForm();
    renderScoreboardSlots();

    try {
      const { api } = global.Slotify;
      const [sportsRes, areasRes, courtsRes] = await Promise.all([
        api.apiRequest('/api/sports'),
        api.apiRequest('/api/areas'),
        api.apiRequest('/api/courts')
      ]);
      sportsCatalog = sportsRes.sports || [];
      areasCatalog = areasRes.areas || [];
      liveCourts = courtsRes.courts || [];
    } catch (_err) {
      sportsCatalog = [];
      areasCatalog = [];
      liveCourts = [];
    }

    renderAll();
  }

  global.addEventListener('slotify:ready', bootHome);
  global.addEventListener('slotify:langchange', renderAll);
})(window);
