(function initRegisterPage(global) {
  function bindRegisterForm() {
    const form = document.getElementById('register-form');
    if (!form) return;

    const alertEl = document.getElementById('register-alert');
    const submitBtn = document.getElementById('register-submit');

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const { i18n, api, validation } = global.Slotify;
      validation.clearFormErrors(form);
      validation.setAlert(alertEl, 'info', '');

      const role = form.role.value;
      const name = form.name.value.trim();
      const email = form.email.value.trim();
      const mobile = form.mobile.value.trim();
      const dateOfBirth = form.date_of_birth.value;
      const password = form.password.value;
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
      if (!validation.isValidEgyptianMobile(mobile)) {
        validation.setFieldError(form, 'mobile', i18n.t('errors.INVALID_MOBILE'));
        hasError = true;
      }
      if (!validation.isValidPastDate(dateOfBirth)) {
        validation.setFieldError(form, 'date_of_birth', i18n.t('errors.INVALID_DOB'));
        hasError = true;
      }
      if (!validation.isValidPassword(password)) {
        validation.setFieldError(form, 'password', i18n.t('errors.WEAK_PASSWORD'));
        hasError = true;
      }
      if (!validation.isValidPhoto(photo)) {
        validation.setFieldError(form, 'photo', i18n.t('errors.INVALID_PHOTO'));
        hasError = true;
      }
      if (hasError) return;

      submitBtn.disabled = true;
      submitBtn.textContent = i18n.t('register.submitting');

      try {
        await api.apiRequest('/api/auth/register', {
          method: 'POST',
          body: {
            role,
            name,
            email,
            mobile,
            date_of_birth: dateOfBirth,
            password,
            photo: photo || undefined
          }
        });
        global.location.href = `/otp.html?email=${encodeURIComponent(email)}`;
      } catch (err) {
        validation.setAlert(alertEl, 'error', i18n.translateError(err));
        if (err.field) {
          validation.setFieldError(form, err.field, i18n.translateError(err));
        }
        submitBtn.disabled = false;
        submitBtn.textContent = i18n.t('register.submit');
      }
    });
  }

  global.addEventListener('slotify:ready', bindRegisterForm);
})(window);
