(function initOwnerDashboard(global) {
  let venuesData = [];
  let areasData = [];
  let sportsData = [];
  let activePeriod = 'month';
  let revenueChart = null;
  let editingCourtId = null;

  function pickLocalized(item, base = 'name') {
    if (!item) return '';
    const lang = global.Slotify.i18n.getLanguage();
    return lang === 'ar' ? item[`${base}Ar`] || item[base] : item[base];
  }

  function getAllCourts() {
    const list = [];
    for (const v of venuesData) {
      for (const c of v.courts || []) {
        list.push({ ...c, venueName: pickLocalized(v, 'name') });
      }
    }
    return list;
  }

  function populateSelects() {
    const areaSelect = document.getElementById('venue-area');
    if (areaSelect) {
      areaSelect.innerHTML = '';
      for (const a of areasData) {
        const opt = document.createElement('option');
        opt.value = String(a.id);
        opt.textContent = `${pickLocalized(a)} — ${pickLocalized(a, 'city')}`;
        areaSelect.appendChild(opt);
      }
    }

    const sportSelect = document.getElementById('court-sport');
    if (sportSelect) {
      sportSelect.innerHTML = '';
      for (const s of sportsData) {
        const opt = document.createElement('option');
        opt.value = String(s.id);
        opt.textContent = pickLocalized(s);
        sportSelect.appendChild(opt);
      }
    }

    const venueSelect = document.getElementById('court-venue');
    if (venueSelect) {
      venueSelect.innerHTML = '';
      for (const v of venuesData) {
        const opt = document.createElement('option');
        opt.value = String(v.id);
        opt.textContent = pickLocalized(v);
        venueSelect.appendChild(opt);
      }
    }

    const allCourts = getAllCourts();
    for (const selectId of ['manual-court', 'closed-court']) {
      const sel = document.getElementById(selectId);
      if (!sel) continue;
      sel.innerHTML = '';
      for (const c of allCourts) {
        if (selectId === 'manual-court' && c.status !== 'APPROVED') continue;
        const opt = document.createElement('option');
        opt.value = String(c.id);
        opt.textContent = `${pickLocalized(c)} (${c.venueName})`;
        sel.appendChild(opt);
      }
    }
  }

  function renderVenues() {
    const container = document.getElementById('owner-venues-list');
    if (!container) return;
    const { t, translateError } = global.Slotify.i18n;
    const { api, validation } = global.Slotify;
    const alertEl = document.getElementById('owner-alert');

    container.innerHTML = '';
    if (venuesData.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'dash-card';
      empty.textContent = t('owner.noData');
      container.appendChild(empty);
      return;
    }

    for (const v of venuesData) {
      const card = document.createElement('div');
      card.className = 'dash-card';

      const heading = document.createElement('h3');
      heading.textContent = `${pickLocalized(v)} — ${pickLocalized(v, 'areaName')}`;
      const addr = document.createElement('p');
      addr.className = 'section-sub';
      addr.textContent = v.address;

      card.appendChild(heading);
      card.appendChild(addr);

      const list = document.createElement('div');
      list.className = 'court-timetable';
      list.style.marginTop = '0.75rem';

      if (!v.courts || v.courts.length === 0) {
        const row = document.createElement('div');
        row.className = 'court-row';
        row.textContent = t('owner.noData');
        list.appendChild(row);
      } else {
        for (const c of v.courts) {
          const row = document.createElement('div');
          row.className = 'court-row';

          const main = document.createElement('div');
          main.className = 'court-row-main';
          const cname = document.createElement('div');
          cname.className = 'court-row-name';
          cname.textContent = pickLocalized(c);

          const meta = document.createElement('div');
          meta.className = 'court-badges tabular';
          const statusTag = document.createElement('span');
          statusTag.className = `tag status-tag--${c.status}`;
          statusTag.textContent = t(`owner.status.${c.status}`);

          const sportTag = document.createElement('span');
          sportTag.className = 'tag';
          sportTag.textContent = pickLocalized(c, 'sportName');

          const priceTag = document.createElement('span');
          priceTag.className = 'tag';
          priceTag.textContent = `${c.pricePerHour} ${t('search.perHour')} | ${c.openTime}–${c.closeTime}`;

          meta.appendChild(statusTag);
          meta.appendChild(sportTag);
          meta.appendChild(priceTag);
          main.appendChild(cname);
          main.appendChild(meta);

          if (c.rejectionReason) {
            const rej = document.createElement('div');
            rej.className = 'field-error';
            rej.textContent = c.rejectionReason;
            main.appendChild(rej);
          }

          const actions = document.createElement('div');
          actions.className = 'booking-actions';

          if (editingCourtId === c.id) {
            const priceIn = document.createElement('input');
            priceIn.type = 'number';
            priceIn.min = '1';
            priceIn.value = String(c.pricePerHour);
            priceIn.style.width = '90px';

            const openIn = document.createElement('input');
            openIn.type = 'time';
            openIn.value = c.openTime;

            const closeIn = document.createElement('input');
            closeIn.type = 'time';
            closeIn.value = c.closeTime;

            const saveBtn = document.createElement('button');
            saveBtn.type = 'button';
            saveBtn.className = 'btn btn--primary';
            saveBtn.textContent = t('owner.saveBtn');
            saveBtn.addEventListener('click', async () => {
              try {
                await api.apiRequest(`/api/owner/courts/${c.id}`, {
                  method: 'PATCH',
                  body: {
                    pricePerHour: Number(priceIn.value),
                    openTime: openIn.value,
                    closeTime: closeIn.value
                  }
                });
                editingCourtId = null;
                validation.setAlert(alertEl, 'success', t('owner.courtUpdatedMsg'));
                await loadVenues();
              } catch (err) {
                validation.setAlert(alertEl, 'error', translateError(err));
              }
            });

            actions.appendChild(priceIn);
            actions.appendChild(openIn);
            actions.appendChild(closeIn);
            actions.appendChild(saveBtn);
          } else {
            const editBtn = document.createElement('button');
            editBtn.type = 'button';
            editBtn.className = 'btn btn--outline';
            editBtn.textContent = t('owner.editCourtBtn');
            editBtn.addEventListener('click', () => {
              editingCourtId = c.id;
              renderVenues();
            });
            actions.appendChild(editBtn);
          }

          const delBtn = document.createElement('button');
          delBtn.type = 'button';
          delBtn.className = 'btn btn--danger';
          delBtn.textContent = t('owner.deleteCourtBtn');
          delBtn.addEventListener('click', async () => {
            try {
              await api.apiRequest(`/api/owner/courts/${c.id}`, { method: 'DELETE' });
              validation.setAlert(alertEl, 'success', t('owner.courtDeletedMsg'));
              await loadVenues();
            } catch (err) {
              validation.setAlert(alertEl, 'error', translateError(err));
            }
          });
          actions.appendChild(delBtn);

          row.appendChild(main);
          row.appendChild(actions);
          list.appendChild(row);
        }
      }

      card.appendChild(list);
      container.appendChild(card);
    }
  }

  async function loadVenues() {
    const res = await global.Slotify.api.apiRequest('/api/owner/venues');
    venuesData = res.venues || [];
    populateSelects();
    renderVenues();
  }

  async function loadBookings() {
    const listEl = document.getElementById('owner-bookings-list');
    if (!listEl) return;
    const { api, i18n, validation } = global.Slotify;
    const { t } = i18n;
    const alertEl = document.getElementById('owner-alert');

    const date = document.getElementById('filter-b-date')?.value || '';
    const status = document.getElementById('filter-b-status')?.value || '';
    const qs = new URLSearchParams();
    if (date) qs.set('date', date);
    if (status) qs.set('status', status);

    const res = await api.apiRequest(`/api/owner/bookings?${qs.toString()}`);
    const bookings = res.bookings || [];
    listEl.innerHTML = '';

    if (bookings.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'court-row';
      empty.textContent = t('owner.noData');
      listEl.appendChild(empty);
      return;
    }

    for (const b of bookings) {
      const row = document.createElement('div');
      row.className = 'court-row';

      const main = document.createElement('div');
      main.className = 'court-row-main';
      const title = document.createElement('div');
      title.className = 'court-row-name';
      title.textContent = `${pickLocalized(b, 'courtName')} — ${b.customerName || ''}`;

      const sub = document.createElement('div');
      sub.className = 'court-row-venue tabular';
      sub.textContent = `${b.date} | ${b.startTime}–${b.endTime} | ${b.bookingNumber} | ${b.source}`;

      const badges = document.createElement('div');
      badges.className = 'court-badges tabular';
      const st = document.createElement('span');
      st.className = `tag status-tag--${b.status}`;
      st.textContent = b.status;
      const amt = document.createElement('span');
      amt.className = 'tag';
      amt.textContent = `${b.totalPrice.toFixed(2)} ${t('myBookings.currency')}`;
      badges.appendChild(st);
      badges.appendChild(amt);

      main.appendChild(title);
      main.appendChild(sub);
      main.appendChild(badges);

      const actions = document.createElement('div');
      actions.className = 'booking-actions';
      if (b.canMarkNoShow) {
        const nsBtn = document.createElement('button');
        nsBtn.type = 'button';
        nsBtn.className = 'btn btn--danger';
        nsBtn.textContent = t('owner.markNoShowBtn');
        nsBtn.addEventListener('click', async () => {
          try {
            await api.apiRequest(`/api/owner/bookings/${b.id}/no-show`, { method: 'POST' });
            validation.setAlert(alertEl, 'success', t('owner.noShowDoneMsg'));
            await loadBookings();
          } catch (err) {
            validation.setAlert(alertEl, 'error', i18n.translateError(err));
          }
        });
        actions.appendChild(nsBtn);
      }

      row.appendChild(main);
      row.appendChild(actions);
      listEl.appendChild(row);
    }
  }

  async function loadClosedPeriods() {
    const listEl = document.getElementById('owner-closed-list');
    if (!listEl) return;
    const { api, i18n, validation } = global.Slotify;
    const { t } = i18n;
    const alertEl = document.getElementById('owner-alert');

    const res = await api.apiRequest('/api/owner/closed-periods');
    const periods = res.closedPeriods || [];
    listEl.innerHTML = '';

    if (periods.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'court-row';
      empty.textContent = t('owner.noData');
      listEl.appendChild(empty);
      return;
    }

    for (const p of periods) {
      const row = document.createElement('div');
      row.className = 'court-row';
      const main = document.createElement('div');
      main.className = 'court-row-main';
      const title = document.createElement('div');
      title.className = 'court-row-name';
      title.textContent = pickLocalized(p, 'courtName');
      const sub = document.createElement('div');
      sub.className = 'court-row-venue tabular';
      sub.textContent = `${p.date} — ${p.reason || '—'}`;
      main.appendChild(title);
      main.appendChild(sub);

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'btn btn--danger';
      delBtn.textContent = t('owner.removeClosedBtn');
      delBtn.addEventListener('click', async () => {
        try {
          await api.apiRequest(`/api/owner/closed-periods/${p.id}`, { method: 'DELETE' });
          await loadClosedPeriods();
        } catch (err) {
          validation.setAlert(alertEl, 'error', i18n.translateError(err));
        }
      });

      row.appendChild(main);
      row.appendChild(delBtn);
      listEl.appendChild(row);
    }
  }

  async function loadRevenue() {
    const { api, i18n } = global.Slotify;
    const { t } = i18n;
    const cur = t('myBookings.currency');
    const report = await api.apiRequest(`/api/owner/revenue?period=${encodeURIComponent(activePeriod)}`);

    document.getElementById('rev-gross').textContent = `${report.totals.grossRevenue.toFixed(2)} ${cur}`;
    document.getElementById('rev-commission').textContent = `${report.totals.commission.toFixed(2)} ${cur}`;
    document.getElementById('rev-net').textContent = `${report.totals.netRevenue.toFixed(2)} ${cur}`;
    document.getElementById('rev-count').textContent = String(report.totals.bookingCount);

    const tbody = document.getElementById('rev-court-tbody');
    tbody.innerHTML = '';
    for (const row of report.byCourt || []) {
      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td></td>
        <td>${row.bookingCount}</td>
        <td>${row.grossRevenue.toFixed(2)} ${cur}</td>
        <td>${row.commission.toFixed(2)} ${cur}</td>
        <td><strong>${row.netRevenue.toFixed(2)} ${cur}</strong></td>
      `;
      tr.firstElementChild.textContent = pickLocalized(row, 'courtName');
      tbody.appendChild(tr);
    }

    const canvas = document.getElementById('owner-revenue-chart');
    if (canvas && global.Chart) {
      if (revenueChart) revenueChart.destroy();
      const labels = (report.series || []).map((s) => s.label);
      const netValues = (report.series || []).map((s) => s.netRevenue);
      revenueChart = new global.Chart(canvas.getContext('2d'), {
        type: 'bar',
        data: {
          labels,
          datasets: [
            {
              label: t('owner.chartTitle'),
              data: netValues,
              backgroundColor: '#0A6847',
              borderColor: '#0D2826',
              borderWidth: 1
            }
          ]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false
        }
      });
    }
  }

  async function loadReviewsAndComplaints() {
    const { api, i18n } = global.Slotify;
    const { t } = i18n;

    const [revRes, compRes] = await Promise.all([
      api.apiRequest('/api/owner/reviews'),
      api.apiRequest('/api/complaints')
    ]);

    const revList = document.getElementById('owner-reviews-list');
    revList.innerHTML = '';
    const reviews = revRes.reviews || [];
    if (reviews.length === 0) {
      revList.textContent = t('owner.reviewsEmpty');
    } else {
      for (const r of reviews) {
        const div = document.createElement('div');
        div.className = 'review-item';
        div.innerHTML = `<div class="review-head"><span></span><span class="tag tag--rating tabular">★ ${r.rating}/5</span></div><p style="margin:0;"></p>`;
        div.querySelector('.review-head span').textContent = `${pickLocalized(r, 'courtName')} — ${r.playerName}`;
        div.querySelector('p').textContent = r.comment || '';
        revList.appendChild(div);
      }
    }

    const compList = document.getElementById('owner-complaints-list');
    compList.innerHTML = '';
    const complaints = compRes.complaints || [];
    if (complaints.length === 0) {
      compList.textContent = t('owner.noData');
    } else {
      for (const c of complaints) {
        const div = document.createElement('div');
        div.className = 'review-item';
        div.innerHTML = `<div class="review-head"><span></span><span class="tag">${c.status}</span></div><p style="margin:0;"></p>`;
        div.querySelector('.review-head span').textContent = c.subject;
        div.querySelector('p').textContent = c.description;
        compList.appendChild(div);
      }
    }
  }

  function bindTabsAndForms() {
    const alertEl = document.getElementById('owner-alert');
    const { api, i18n, validation } = global.Slotify;
    const { t } = i18n;

    document.querySelectorAll('[data-owner-tab]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const target = btn.dataset.ownerTab;
        document.querySelectorAll('[data-owner-tab]').forEach((b) => b.classList.toggle('is-active', b === btn));
        ['venues', 'bookings', 'closed', 'revenue', 'reviews'].forEach((name) => {
          document.getElementById(`tab-${name}`)?.classList.toggle('hidden', name !== target);
        });
        if (target === 'bookings') await loadBookings();
        if (target === 'closed') await loadClosedPeriods();
        if (target === 'revenue') await loadRevenue();
        if (target === 'reviews') await loadReviewsAndComplaints();
      });
    });

    document.querySelectorAll('[data-rev-period]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        activePeriod = btn.dataset.revPeriod;
        document.querySelectorAll('[data-rev-period]').forEach((b) => b.classList.toggle('is-active', b === btn));
        await loadRevenue();
      });
    });

    document.getElementById('create-venue-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const form = e.currentTarget;
      try {
        await api.apiRequest('/api/owner/venues', {
          method: 'POST',
          body: {
            name: form.name.value,
            areaId: Number(form.areaId.value),
            address: form.address.value
          }
        });
        form.reset();
        await loadVenues();
      } catch (err) {
        validation.setAlert(alertEl, 'error', i18n.translateError(err));
      }
    });

    document.getElementById('create-court-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const form = e.currentTarget;
      try {
        await api.apiRequest('/api/owner/courts', {
          method: 'POST',
          body: {
            venueId: Number(form.venueId.value),
            sportId: Number(form.sportId.value),
            name: form.name.value,
            pricePerHour: Number(form.pricePerHour.value),
            openTime: form.openTime.value,
            closeTime: form.closeTime.value
          }
        });
        form.reset();
        validation.setAlert(alertEl, 'success', t('owner.courtCreatedMsg'));
        await loadVenues();
      } catch (err) {
        validation.setAlert(alertEl, 'error', i18n.translateError(err));
      }
    });

    document.getElementById('manual-booking-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const form = e.currentTarget;
      try {
        await api.apiRequest('/api/owner/bookings/manual', {
          method: 'POST',
          body: {
            courtId: Number(form.courtId.value),
            date: form.date.value,
            startTime: form.startTime.value,
            durationMinutes: Number(form.durationMinutes.value),
            customerName: form.customerName.value,
            customerPhone: form.customerPhone.value
          }
        });
        validation.setAlert(alertEl, 'success', t('owner.manualCreatedMsg'));
        await loadBookings();
      } catch (err) {
        validation.setAlert(alertEl, 'error', i18n.translateError(err));
      }
    });

    document.getElementById('owner-bookings-filter')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      await loadBookings();
    });

    document.getElementById('closed-period-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const form = e.currentTarget;
      try {
        await api.apiRequest(`/api/owner/courts/${Number(form.courtId.value)}/closed-periods`, {
          method: 'POST',
          body: {
            date: form.date.value,
            startTime: form.startTime.value,
            endTime: form.endTime.value,
            reason: form.reason.value
          }
        });
        form.reason.value = '';
        await loadClosedPeriods();
      } catch (err) {
        validation.setAlert(alertEl, 'error', i18n.translateError(err));
      }
    });

    document.getElementById('owner-complaint-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const form = e.currentTarget;
      try {
        await api.apiRequest('/api/complaints', {
          method: 'POST',
          body: {
            subject: form.subject.value,
            description: form.description.value
          }
        });
        form.reset();
        validation.setAlert(alertEl, 'success', t('owner.complaintSentMsg'));
        await loadReviewsAndComplaints();
      } catch (err) {
        validation.setAlert(alertEl, 'error', i18n.translateError(err));
      }
    });
  }

  async function initPage(user) {
    const alertEl = document.getElementById('owner-alert');
    const dashEl = document.getElementById('owner-dashboard');
    const { api, i18n, validation } = global.Slotify;

    if (!user) {
      global.location.href = `/login.html?next=${encodeURIComponent('/owner.html')}`;
      return;
    }
    if (user.role !== 'OWNER') {
      validation.setAlert(alertEl, 'error', i18n.t('owner.ownerOnly'));
      return;
    }

    dashEl.classList.remove('hidden');
    bindTabsAndForms();

    const [areasRes, sportsRes] = await Promise.all([
      api.apiRequest('/api/areas'),
      api.apiRequest('/api/sports')
    ]);
    areasData = areasRes.areas || [];
    sportsData = sportsRes.sports || [];
    await loadVenues();
  }

  global.addEventListener('slotify:ready', (ev) => {
    initPage(ev.detail?.user || null);
  });

  global.addEventListener('slotify:langchange', () => {
    populateSelects();
    renderVenues();
  });
})(window);
