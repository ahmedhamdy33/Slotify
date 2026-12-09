(function initHomePage(global) {
  let selectedSport = 'all';

  const PREVIEW_SLOTS = [
    { time: '18:30', state: 'booked', key: 'home.slotBooked' },
    { time: '19:00', state: 'available', key: 'home.slotAvailable' },
    { time: '19:30', state: 'available', key: 'home.slotAvailable' },
    { time: '20:00', state: 'closed', key: 'home.slotClosed' },
    { time: '20:30', state: 'available', key: 'home.slotAvailable' },
    { time: '21:00', state: 'booked', key: 'home.slotBooked' }
  ];

  const SPORT_TAB_KEYS = [
    'all',
    'padel',
    'football',
    'basketball',
    'tennis',
    'volleyball',
    'table-tennis'
  ];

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

    for (const sportSlug of SPORT_TAB_KEYS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `sport-tab${selectedSport === sportSlug ? ' is-active' : ''}`;
      btn.setAttribute('role', 'tab');
      btn.setAttribute('aria-selected', String(selectedSport === sportSlug));
      btn.textContent = t(`home.sportsList.${sportSlug}`);
      btn.addEventListener('click', () => {
        selectedSport = sportSlug;
        renderSportTabs();
        renderTimetable();
      });
      tabsContainer.appendChild(btn);
    }
  }

  /**
   * Render the court timetable rows filtered by selected sport.
   */
  function renderTimetable() {
    const list = document.getElementById('court-timetable');
    if (!list) return;
    const { t } = global.Slotify.i18n;
    const sampleCourts = Array.isArray(t('home.sampleCourts')) ? t('home.sampleCourts') : [];
    const filtered =
      selectedSport === 'all'
        ? sampleCourts
        : sampleCourts.filter((court) => court.sport === selectedSport);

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
      nameEl.textContent = court.name;

      const venueEl = document.createElement('div');
      venueEl.className = 'court-row-venue';
      venueEl.textContent = court.venue;

      main.appendChild(nameEl);
      main.appendChild(venueEl);

      const meta = document.createElement('div');
      meta.className = 'court-row-meta tabular';

      const hoursEl = document.createElement('span');
      hoursEl.className = 'court-hours';
      hoursEl.textContent = court.hours;

      const priceEl = document.createElement('span');
      priceEl.className = 'court-price';
      priceEl.textContent = court.price;

      const bookLink = document.createElement('a');
      bookLink.className = 'btn btn--dark';
      bookLink.href = global.Slotify.currentUser ? '/profile.html#bookings' : '/login.html';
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
   * Handle quick search submission by updating the sport filter and scrolling to timetable.
   */
  function bindSearchForm() {
    const form = document.getElementById('home-search-form');
    if (!form) return;

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const sport = document.getElementById('search-sport')?.value || 'all';
      selectedSport = sport;
      renderSportTabs();
      renderTimetable();
      document.getElementById('courts')?.scrollIntoView({ behavior: 'smooth' });
    });
  }

  function renderAll() {
    renderScoreboardSlots();
    renderSportTabs();
    renderTimetable();
  }

  global.addEventListener('slotify:ready', () => {
    bindSearchForm();
    renderAll();
  });

  global.addEventListener('slotify:langchange', renderAll);
})(window);
