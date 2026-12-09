(function initOtpPage(global) {
  function bindOtpPage() {
    const form = document.getElementById('otp-form');
    if (!form) return;

    const alertEl = document.getElementById('otp-alert');
    const verifyBtn = document.getElementById('otp-verify-btn');
    const resendBtn = document.getElementById('otp-resend-btn');

    const params = new URLSearchParams(global.location.search);
    const emailParam = params.get('email');
    if (emailParam) {
      form.email.value = emailParam;
    }

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const { i18n, api, validation } = global.Slotify;
      validation.clearFormErrors(form);
      validation.setAlert(alertEl, 'info', '');

      const email = form.email.value.trim();
      const otp = form.otp.value.trim();
      let hasError = false;

      if (!validation.isValidEmail(email)) {
        validation.setFieldError(form, 'email', i18n.t('errors.INVALID_EMAIL'));
        hasError = true;
      }
      if (!validation.isValidOtp(otp)) {
        validation.setFieldError(form, 'otp', i18n.t('errors.OTP_INVALID_FORMAT'));
        hasError = true;
      }
      if (hasError) return;

      verifyBtn.disabled = true;
      verifyBtn.textContent = i18n.t('otp.verifying');

      try {
        await api.apiRequest('/api/auth/verify-otp', {
          method: 'POST',
          body: { email, otp }
        });
        validation.setAlert(alertEl, 'success', i18n.t('otp.verifiedSuccess'));
        form.otp.value = '';
      } catch (err) {
        validation.setAlert(alertEl, 'error', i18n.translateError(err));
      } finally {
        verifyBtn.disabled = false;
        verifyBtn.textContent = i18n.t('otp.verifyBtn');
      }
    });

    resendBtn.addEventListener('click', async () => {
      const { i18n, api, validation } = global.Slotify;
      validation.clearFormErrors(form);
      validation.setAlert(alertEl, 'info', '');

      const email = form.email.value.trim();
      if (!validation.isValidEmail(email)) {
        validation.setFieldError(form, 'email', i18n.t('errors.INVALID_EMAIL'));
        return;
      }

      resendBtn.disabled = true;
      resendBtn.textContent = i18n.t('otp.resending');

      try {
        await api.apiRequest('/api/auth/resend-otp', {
          method: 'POST',
          body: { email }
        });
        validation.setAlert(alertEl, 'success', i18n.t('otp.resentSuccess'));
      } catch (err) {
        validation.setAlert(alertEl, 'error', i18n.translateError(err));
      } finally {
        resendBtn.disabled = false;
        resendBtn.textContent = i18n.t('otp.resendBtn');
      }
    });
  }

  global.addEventListener('slotify:ready', bindOtpPage);
})(window);
