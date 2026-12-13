(function initAdminDashboard(global) {
  let pendingCourts = [];
  let usersList = [];

  function pickLocalized(item, base = 'name') {
    if (!item) return '';
    const lang = global.Slotify.i18n.getLanguage();
    return lang === 'ar' ? item[`${base}Ar`] || item[base] : item[base];
  }

  function renderPendingCourts() {
    const listEl = document.getElementById('admin-pending-courts');
    const alertEl = document.getElementById('admin-alert');
    if (!listEl) return;

    const { api, i18n, validation } = global.Slotify;
    const { t } = i18n;
    listEl.innerHTML = '';

    if (pendingCourts.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'court-row';
      empty.textContent = t('admin.pendingEmpty');
      listEl.appendChild(empty);
      return;
    }

    for (const c of pendingCourts) {
      const row = document.createElement('div');
      row.className = 'court-row';

      const main = document.createElement('div');
      main.className = 'court-row-main';
      const title = document.createElement('div');
      title.className = 'court-row-name';
      title.textContent = `${pickLocalized(c)} (${pickLocalized(c, 'sportName')})`;

      const sub = document.createElement('div');
      sub.className = 'court-row-venue tabular';
      sub.textContent = `${pickLocalized(c, 'venueName')} — ${pickLocalized(c, 'areaName')} | ${c.pricePerHour} ${t('search.perHour')} | ${c.openTime}–${c.closeTime} | ${c.ownerName}`;

      main.appendChild(title);
      main.appendChild(sub);

      const actions = document.createElement('div');
      actions.className = 'booking-actions';

      const reasonInput = document.createElement('input');
      reasonInput.type = 'text';
      reasonInput.placeholder = t('admin.reasonPlaceholder');
      reasonInput.style.minWidth = '180px';

      const approveBtn = document.createElement('button');
      approveBtn.type = 'button';
      approveBtn.className = 'btn btn--primary';
      approveBtn.textContent = t('admin.approveBtn');
      approveBtn.addEventListener('click', async () => {
        try {
          await api.apiRequest(`/api/admin/courts/${c.id}/approve`, { method: 'POST' });
          validation.setAlert(alertEl, 'success', t('admin.approvedMsg'));
          await refreshSections(global.Slotify.currentUser);
        } catch (err) {
          validation.setAlert(alertEl, 'error', i18n.translateError(err));
        }
      });

      const rejectBtn = document.createElement('button');
      rejectBtn.type = 'button';
      rejectBtn.className = 'btn btn--danger';
      rejectBtn.textContent = t('admin.rejectBtn');
      rejectBtn.addEventListener('click', async () => {
        const reason = reasonInput.value.trim();
        if (reason.length < 3) {
          validation.setAlert(alertEl, 'error', t('errors.REJECTION_REASON_REQUIRED'));
          return;
        }
        try {
          await api.apiRequest(`/api/admin/courts/${c.id}/reject`, {
            method: 'POST',
            body: { reason }
          });
          validation.setAlert(alertEl, 'success', t('admin.rejectedMsg'));
          await refreshSections(global.Slotify.currentUser);
        } catch (err) {
          validation.setAlert(alertEl, 'error', i18n.translateError(err));
        }
      });

      actions.appendChild(reasonInput);
      actions.appendChild(approveBtn);
      actions.appendChild(rejectBtn);

      row.appendChild(main);
      row.appendChild(actions);
      listEl.appendChild(row);
    }
  }

  function renderUsersTable() {
    const tbody = document.getElementById('admin-users-tbody');
    if (!tbody) return;
    const { t } = global.Slotify.i18n;
    tbody.innerHTML = '';

    for (const u of usersList) {
      const tr = document.createElement('tr');
      const roleKey = u.role === 'ADMIN' && u.adminType ? u.adminType : u.role;
      const roleText = t(`roles.${roleKey}`);
      const statusText = u.isActive ? t('admin.activeLabel') : t('admin.inactiveLabel');

      [u.name, u.email, u.mobile, roleText, statusText].forEach((val, idx) => {
        const td = document.createElement('td');
        if (idx === 2) td.className = 'tabular';
        td.textContent = val;
        tr.appendChild(td);
      });
      tbody.appendChild(tr);
    }
  }

  async function refreshSections(user) {
    if (!user || user.role !== 'ADMIN') return;
    const { api } = global.Slotify;

    const canStats = user.adminType === 'SUPER_ADMIN';
    const canModerate = user.adminType === 'MODERATOR' || user.adminType === 'SUPER_ADMIN';
    const canUsers = user.adminType === 'SUPPORT_ADMIN' || user.adminType === 'SUPER_ADMIN';

    document.getElementById('admin-stats-section')?.classList.toggle('hidden', !canStats);
    document.getElementById('admin-courts-section')?.classList.toggle('hidden', !canModerate);
    document.getElementById('admin-users-section')?.classList.toggle('hidden', !canUsers);

    const tasks = [];
    if (canStats) {
      tasks.push(
        api.apiRequest('/api/admin/stats').then((res) => {
          document.getElementById('stat-users').textContent = String(res.stats.totalUsers);
          document.getElementById('stat-courts').textContent = String(res.stats.totalCourts);
          document.getElementById('stat-bookings').textContent = String(res.stats.totalBookings);
          document.getElementById('stat-commission').textContent = res.stats.totalCommissionEarned.toFixed(2);
        })
      );
    }
    if (canModerate) {
      tasks.push(
        api.apiRequest('/api/admin/courts/pending').then((res) => {
          pendingCourts = res.courts || [];
          renderPendingCourts();
        })
      );
    }
    if (canUsers) {
      tasks.push(
        api.apiRequest('/api/admin/users').then((res) => {
          usersList = res.users || [];
          renderUsersTable();
        })
      );
    }

    await Promise.all(tasks);
  }

  async function initPage(user) {
    const alertEl = document.getElementById('admin-alert');
    const dashEl = document.getElementById('admin-dashboard');
    const { i18n, validation } = global.Slotify;

    if (!user) {
      global.location.href = `/login.html?next=${encodeURIComponent('/admin.html')}`;
      return;
    }
    if (user.role !== 'ADMIN') {
      validation.setAlert(alertEl, 'error', i18n.t('admin.adminOnly'));
      return;
    }

    dashEl.classList.remove('hidden');
    try {
      await refreshSections(user);
    } catch (err) {
      validation.setAlert(alertEl, 'error', i18n.translateError(err));
    }
  }

  global.addEventListener('slotify:ready', (ev) => {
    initPage(ev.detail?.user || null);
  });

  global.addEventListener('slotify:langchange', () => {
    renderPendingCourts();
    renderUsersTable();
  });
})(window);
