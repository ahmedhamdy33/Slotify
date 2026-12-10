(function initLoginPage(global) {
  function bindLoginForm() {
    const form = document.getElementById('login-form');
    if (!form) return;

    const alertEl = document.getElementById('login-alert');
    const submitBtn = document.getElementById('login-submit');

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const { i18n, api, validation } = global.Slotify;
      validation.clearFormErrors(form);
      validation.setAlert(alertEl, 'info', '');

      const mobile = form.mobile.value.trim();
      const password = form.password.value;
      let hasError = false;

      if (!validation.isValidEgyptianMobile(mobile)) {
        validation.setFieldError(form, 'mobile', i18n.t('errors.INVALID_MOBILE'));
        hasError = true;
      }
      if (!password) {
        validation.setFieldError(form, 'password', i18n.t('errors.PASSWORD_REQUIRED'));
        hasError = true;
      }
      if (hasError) return;

      submitBtn.disabled = true;
      submitBtn.textContent = i18n.t('login.submitting');

      try {
        await api.apiRequest('/api/auth/login', {
          method: 'POST',
          body: { mobile, password }
        });
        validation.setAlert(alertEl, 'success', i18n.t('login.success'));
        const params = new URLSearchParams(global.location.search);
        const nextUrl = params.get('next');
        if (nextUrl && nextUrl.startsWith('/') && !nextUrl.startsWith('//')) {
          global.location.href = nextUrl;
        } else {
          global.location.href = '/profile.html';
        }
      } catch (err) {
        validation.setAlert(alertEl, 'error', i18n.translateError(err));
        if (err.field) {
          validation.setFieldError(form, err.field, i18n.translateError(err));
        }
        submitBtn.disabled = false;
        submitBtn.textContent = i18n.t('login.submit');
      }
    });
  }

  global.addEventListener('slotify:ready', bindLoginForm);
})(window);
