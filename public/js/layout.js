(function initSlotifyLayout(global) {
  let currentUser = null;

  /**
   * Compute navigation items appropriate for the current role (Guest, Player, Owner, Admin).
   *
   * @param {object|null} user
   * @returns {Array<{ href: string, labelKey: string, cta?: boolean }>}
   */
  function getNavItemsForRole(user) {
    if (!user) {
      return [
        { href: '/', labelKey: 'nav.home' },
        { href: '/search.html', labelKey: 'nav.courts' },
        { href: '/about.html', labelKey: 'nav.about' },
        { href: '/login.html', labelKey: 'nav.login' },
        { href: '/register.html', labelKey: 'nav.register', cta: true }
      ];
    }

    if (user.role === 'OWNER') {
      return [
        { href: '/', labelKey: 'nav.home' },
        { href: '/profile.html#owner', labelKey: 'nav.ownerDashboard' },
        { href: '/profile.html', labelKey: 'nav.profile' },
        { href: '/about.html', labelKey: 'nav.about' }
      ];
    }

    if (user.role === 'ADMIN') {
      return [
        { href: '/', labelKey: 'nav.home' },
        { href: '/profile.html#admin', labelKey: 'nav.adminDashboard' },
        { href: '/profile.html', labelKey: 'nav.profile' },
        { href: '/about.html', labelKey: 'nav.about' }
      ];
    }

    // PLAYER
    return [
      { href: '/', labelKey: 'nav.home' },
      { href: '/search.html', labelKey: 'nav.courts' },
      { href: '/profile.html#bookings', labelKey: 'nav.myBookings' },
      { href: '/profile.html', labelKey: 'nav.profile' },
      { href: '/about.html', labelKey: 'nav.about' }
    ];
  }

  /**
   * Determine if a nav item matches the current browser pathname.
   */
  function isCurrentPath(href) {
    const path = global.location.pathname || '/';
    const cleanHref = href.split('#')[0] || '/';
    if (cleanHref === '/' && (path === '/' || path === '/index.html')) {
      return !href.includes('#');
    }
    return cleanHref !== '/' && path === cleanHref && !href.includes('#');
  }

  /**
   * Render the shared header with role-aware navigation and RTL/LTR toggle.
   */
  function renderHeader() {
    const header = document.getElementById('site-header');
    if (!header) return;

    const activeUser = global.Slotify.currentUser !== undefined ? global.Slotify.currentUser : currentUser;
    const { i18n, api } = global.Slotify;
    const t = i18n.t;
    const items = getNavItemsForRole(activeUser);
    const roleLabel = activeUser
      ? (activeUser.role === 'ADMIN' && activeUser.adminType
          ? t(`roles.${activeUser.adminType}`)
          : t(`roles.${activeUser.role}`))
      : t('roles.GUEST');

    header.className = 'site-header';
    header.innerHTML = '';

    const skipLink = document.createElement('a');
    skipLink.href = '#main-content';
    skipLink.className = 'skip-link';
    skipLink.textContent = t('skipToContent');
    header.appendChild(skipLink);

    const container = document.createElement('div');
    container.className = 'container header-inner';

    const bar = document.createElement('div');
    bar.className = 'header-bar';

    const brand = document.createElement('a');
    brand.href = '/';
    brand.className = 'brand-link';
    brand.innerHTML = `
      <img src="/images/slotify-icon.svg" width="40" height="40" alt="Slotify">
      <span class="brand-text">
        <span class="brand-name"></span>
        <span class="brand-tagline"></span>
      </span>
    `;
    brand.querySelector('.brand-name').textContent = t('brand');
    brand.querySelector('.brand-tagline').textContent = t('brandTagline');

    const actions = document.createElement('div');
    actions.className = 'header-actions';

    const langBtn = document.createElement('button');
    langBtn.type = 'button';
    langBtn.id = 'lang-switch-btn';
    langBtn.className = 'lang-btn';
    langBtn.textContent = t('nav.switchLang');
    langBtn.setAttribute('aria-label', t('nav.switchLangAria'));
    langBtn.addEventListener('click', async () => {
      const next = i18n.getLanguage() === 'ar' ? 'en' : 'ar';
      await i18n.setLanguage(next);
    });

    const toggleBtn = document.createElement('button');
    toggleBtn.type = 'button';
    toggleBtn.id = 'mobile-nav-toggle';
    toggleBtn.className = 'nav-toggle';
    toggleBtn.setAttribute('aria-expanded', 'false');
    toggleBtn.setAttribute('aria-controls', 'primary-nav');
    toggleBtn.textContent = t('nav.menu');

    actions.appendChild(langBtn);
    actions.appendChild(toggleBtn);
    bar.appendChild(brand);
    bar.appendChild(actions);

    const nav = document.createElement('nav');
    nav.id = 'primary-nav';
    nav.className = 'site-nav';
    nav.setAttribute('aria-label', 'Primary');

    const ul = document.createElement('ul');
    ul.className = 'nav-links';

    for (const item of items) {
      const li = document.createElement('li');
      const a = document.createElement('a');
      a.href = item.href;
      a.className = 'nav-link';
      if (item.cta) a.classList.add('nav-link--cta');
      if (isCurrentPath(item.href)) a.classList.add('is-active');
      a.textContent = t(item.labelKey);
      li.appendChild(a);
      ul.appendChild(li);
    }

    nav.appendChild(ul);

    if (activeUser) {
      const meta = document.createElement('div');
      meta.className = 'nav-user-meta';

      const chip = document.createElement('span');
      chip.className = 'role-chip';
      chip.textContent = `${roleLabel}: ${activeUser.name}`;

      const logoutBtn = document.createElement('button');
      logoutBtn.type = 'button';
      logoutBtn.id = 'nav-logout-btn';
      logoutBtn.className = 'nav-logout-btn';
      logoutBtn.textContent = t('nav.logout');
      logoutBtn.addEventListener('click', async () => {
        try {
          await api.apiRequest('/api/auth/logout', { method: 'POST' });
        } catch (_err) {
          // Proceed with redirect even if session already expired
        }
        global.location.href = '/login.html';
      });

      meta.appendChild(chip);
      meta.appendChild(logoutBtn);
      nav.appendChild(meta);
    }

    toggleBtn.addEventListener('click', () => {
      const open = nav.classList.toggle('is-open');
      toggleBtn.setAttribute('aria-expanded', String(open));
    });

    container.appendChild(bar);
    container.appendChild(nav);
    header.appendChild(container);
  }

  /**
   * Render the shared footer across all pages.
   */
  function renderFooter() {
    const footer = document.getElementById('site-footer');
    if (!footer) return;

    const { t } = global.Slotify.i18n;
    footer.className = 'site-footer';
    footer.innerHTML = `
      <div class="container">
        <div class="footer-grid">
          <div>
            <h2 class="footer-heading" id="footer-brand"></h2>
            <p id="footer-summary"></p>
          </div>
          <div>
            <h2 class="footer-heading" id="footer-links-title"></h2>
            <ul class="footer-list">
              <li><a href="/" id="footer-home"></a></li>
              <li><a href="/about.html" id="footer-about"></a></li>
              <li><a href="/login.html" id="footer-login"></a></li>
              <li><a href="/register.html" id="footer-register"></a></li>
            </ul>
          </div>
          <div>
            <h2 class="footer-heading" id="footer-rules-title"></h2>
            <ul class="footer-list">
              <li id="footer-rule-deposit"></li>
              <li id="footer-rule-cancel"></li>
              <li id="footer-rule-tz"></li>
            </ul>
          </div>
        </div>
        <div class="footer-bottom" id="footer-copy"></div>
      </div>
    `;

    footer.querySelector('#footer-brand').textContent = t('brand');
    footer.querySelector('#footer-summary').textContent = t('footer.summary');
    footer.querySelector('#footer-links-title').textContent = t('footer.linksTitle');
    footer.querySelector('#footer-home').textContent = t('nav.home');
    footer.querySelector('#footer-about').textContent = t('nav.about');
    footer.querySelector('#footer-login').textContent = t('nav.login');
    footer.querySelector('#footer-register').textContent = t('nav.register');
    footer.querySelector('#footer-rules-title').textContent = t('footer.rulesTitle');
    footer.querySelector('#footer-rule-deposit').textContent = t('footer.rulesDeposit');
    footer.querySelector('#footer-rule-cancel').textContent = t('footer.rulesCancel');
    footer.querySelector('#footer-rule-tz').textContent = t('footer.rulesTimezone');
    footer.querySelector('#footer-copy').textContent = t('footer.copyright');
  }

  /**
   * Boot i18n and current user session, then render shared chrome.
   */
  async function bootShell() {
    const { i18n, api } = global.Slotify;
    await i18n.initI18n();

    try {
      const me = await api.apiRequest('/api/auth/me');
      currentUser = me?.user || null;
    } catch (_err) {
      currentUser = null;
    }

    global.Slotify.currentUser = currentUser;
    renderHeader();
    renderFooter();

    global.addEventListener('slotify:langchange', () => {
      renderHeader();
      renderFooter();
    });

    global.dispatchEvent(
      new CustomEvent('slotify:ready', {
        detail: { user: currentUser, lang: i18n.getLanguage() }
      })
    );
  }

  document.addEventListener('DOMContentLoaded', bootShell);

  global.Slotify = global.Slotify || {};
  global.Slotify.layout = {
    getNavItemsForRole,
    renderHeader,
    renderFooter
  };
})(window);
