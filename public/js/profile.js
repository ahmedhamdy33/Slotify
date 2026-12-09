(function initProfilePage(global) {
  /**
   * Build a clean fallback SVG avatar data URI showing the user's first initial.
   */
  function buildFallbackAvatar(name) {
    const initial = (name && name.trim()[0] ? name.trim()[0] : 'S').toUpperCase();
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 96 96">
      <rect width="96" height="96" fill="#0D2826"/>
      <text x="48" y="56" text-anchor="middle" fill="#F6B93B" font-family="sans-serif" font-size="36" font-weight="700">${initial.replace(/[<>&"']/g, '')}</text>
    </svg>`;
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  }

  function renderProfileView(user) {
    const guestBox = document.getElementById('profile-guest-box');
    const contentBox = document.getElementById('profile-content');
    if (!guestBox || !contentBox) return;

    if (!user) {
      guestBox.classList.remove('hidden');
      contentBox.classList.add('hidden');
      return;
    }

    guestBox.classList.add('hidden');
    contentBox.classList.remove('hidden');

    const { t } = global.Slotify.i18n;
    const roleKey = user.role === 'ADMIN' && user.adminType ? user.adminType : user.role;

    const avatarEl = document.getElementById('profile-avatar');
    const fallbackSrc = buildFallbackAvatar(user.name);
    avatarEl.onerror = () => {
      avatarEl.onerror = null;
      avatarEl.src = fallbackSrc;
    };
    avatarEl.src = user.photo || fallbackSrc;

    document.getElementById('profile-display-name').textContent = user.name;
    document.getElementById('profile-role-badge').textContent = `${t('profile.roleBadge')}: ${t(`roles.${roleKey}`)}`;
    document.getElementById('profile-mobile').textContent = user.mobile || '';
    document.getElementById('profile-dob').textContent = user.dateOfBirth || '—';

    const finesBlock = document.getElementById('profile-fines-block');
    if (user.role === 'PLAYER') {
      finesBlock.classList.remove('hidden');
      document.getElementById('profile-fines').textContent = `${user.totalFines ?? 0} ${t('profile.finesUnit')}`;
    } else {
      finesBlock.classList.add('hidden');
    }

    const form = document.getElementById('profile-form');
    form.name.value = user.name || '';
    form.email.value = user.email || '';
    form.photo.value = user.photo || '';

    const wsTitle = document.getElementById('workspace-title');
    const wsDesc = document.getElementById('workspace-desc');
    if (user.role === 'OWNER') {
      wsTitle.textContent = t('profile.workspaceOwnerTitle');
      wsDesc.textContent = t('profile.workspaceOwnerDesc');
    } else if (user.role === 'ADMIN') {
      wsTitle.textContent = t('profile.workspaceAdminTitle');
      wsDesc.textContent = t('profile.workspaceAdminDesc');
    } else {
      wsTitle.textContent = t('profile.workspacePlayerTitle');
      wsDesc.textContent = t('profile.workspacePlayerDesc');
    }
  }

  function bindProfileForm() {
    const form = document.getElementById('profile-form');
    if (!form) return;

    const alertEl = document.getElementById('profile-alert');
    const saveBtn = document.getElementById('profile-save-btn');

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const { i18n, api, validation } = global.Slotify;
      validation.clearFormErrors(form);
      validation.setAlert(alertEl, 'info', '');

      const name = form.name.value.trim();
      const email = form.email.value.trim();
      const photo = form.photo.value.trim();

      let hasError = false;
      if (!validation.isValidName(name)) {
        validation.setFieldError(form, 'name', i18n.t('errors.INVALID_NAME'));
        hasError = true;
      }
      if (!validation.isValidEmail(email)) {
        validation.setFieldError(form, 'email', i18n.t('errors.INVALID_EMAIL'));
        hasError = true;
      }
      if (!validation.isValidPhoto(photo)) {
        validation.setFieldError(form, 'photo', i18n.t('errors.INVALID_PHOTO'));
        hasError = true;
      }
      if (hasError) return;

      saveBtn.disabled = true;
      saveBtn.textContent = i18n.t('profile.saving');

      try {
        const res = await api.apiRequest('/api/profile', {
          method: 'PATCH',
          body: { name, email, photo: photo || null }
        });
        global.Slotify.currentUser = res.user;
        global.Slotify.layout.renderHeader();
        renderProfileView(res.user);
        validation.setAlert(alertEl, 'success', i18n.t('profile.savedSuccess'));
      } catch (err) {
        validation.setAlert(alertEl, 'error', i18n.translateError(err));
        if (err.field) {
          validation.setFieldError(form, err.field, i18n.translateError(err));
        }
      } finally {
        saveBtn.disabled = false;
        saveBtn.textContent = i18n.t('profile.saveBtn');
      }
    });
  }

  global.addEventListener('slotify:ready', (ev) => {
    bindProfileForm();
    renderProfileView(ev.detail?.user || null);
  });

  global.addEventListener('slotify:langchange', () => {
    renderProfileView(global.Slotify.currentUser || null);
  });
})(window);
