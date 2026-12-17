/* ===== Max (max/index.html) =====
 *
 * Sign in, create an account, show who is signed in, sign out.
 * Server calls go through ApiClient (js/api-client.js). Text that comes from the
 * user or the server is written with textContent only, never as HTML.
 */

(() => {
  const checkingView = document.getElementById('auth-checking');
  const formsView = document.getElementById('auth-forms');
  const signedInView = document.getElementById('auth-signed-in');
  const showLoginButton = document.getElementById('show-login');
  const showRegisterButton = document.getElementById('show-register');
  const loginForm = document.getElementById('form-login');
  const registerForm = document.getElementById('form-register');
  const logoutButton = document.getElementById('logout-button');
  const signedInError = document.getElementById('signed-in-error');

  // ==================== Views ====================

  function showView(view) {
    checkingView.hidden = view !== 'checking';
    formsView.hidden = view !== 'forms';
    signedInView.hidden = view !== 'signed-in';
  }

  // "#register" in the address opens the create account form, so it can be linked to.
  function selectForm(formName) {
    const showRegister = formName === 'register';
    loginForm.hidden = showRegister;
    registerForm.hidden = !showRegister;
    showLoginButton.setAttribute('aria-pressed', String(!showRegister));
    showRegisterButton.setAttribute('aria-pressed', String(showRegister));
    clearErrors(loginForm);
    clearErrors(registerForm);
    history.replaceState(null, '', showRegister ? '#register' : location.pathname + location.search);
  }

  function showSignedIn(user) {
    document.getElementById('profile-name').textContent = user.name;
    document.getElementById('profile-username').textContent = user.username;
    document.getElementById('profile-email').textContent = user.email;
    signedInError.hidden = true;
    history.replaceState(null, '', location.pathname + location.search);
    showView('signed-in');
  }

  // ==================== Form helpers ====================

  function generalError(form) {
    return form.querySelector('.auth-error');
  }

  function clearErrors(form) {
    form.querySelectorAll('[data-error-for]').forEach((slot) => {
      slot.textContent = '';
      slot.hidden = true;
    });
    form.querySelectorAll('[aria-invalid]').forEach((input) => input.removeAttribute('aria-invalid'));
    generalError(form).textContent = '';
    generalError(form).hidden = true;
  }

  // Field messages go under their field; anything else shows above the button.
  function showErrors(form, error) {
    let fieldMessageShown = false;
    for (const [field, message] of Object.entries(error.fieldErrors || {})) {
      const slot = form.querySelector('[data-error-for="' + CSS.escape(field) + '"]');
      const input = form.elements.namedItem(field);
      if (!slot || !input) continue;
      slot.textContent = message;
      slot.hidden = false;
      input.setAttribute('aria-invalid', 'true');
      fieldMessageShown = true;
    }
    if (!fieldMessageShown) {
      generalError(form).textContent = error.message;
      generalError(form).hidden = false;
    }
  }

  function setBusy(form, busy, busyText) {
    const button = form.querySelector('[type="submit"]');
    if (busy) {
      button.dataset.idleText = button.textContent;
      button.textContent = busyText;
    } else if (button.dataset.idleText) {
      button.textContent = button.dataset.idleText;
    }
    button.disabled = busy;
    form.setAttribute('aria-busy', String(busy));
  }

  function hidePasswords(form) {
    form.querySelectorAll('.auth-reveal').forEach((button) => setPasswordVisible(button, false));
  }

  function setPasswordVisible(button, visible) {
    const input = button.parentElement.querySelector('input');
    input.type = visible ? 'text' : 'password';
    button.textContent = visible ? 'HIDE' : 'SHOW';
    button.setAttribute('aria-pressed', String(visible));
    button.setAttribute('aria-label', visible ? 'Hide password' : 'Show password');
  }

  function fieldValue(form, name) {
    return form.elements.namedItem(name).value;
  }

  // ==================== Events ====================

  showLoginButton.addEventListener('click', () => selectForm('login'));
  showRegisterButton.addEventListener('click', () => selectForm('register'));

  document.querySelectorAll('.auth-reveal').forEach((button) => {
    button.addEventListener('click', () => setPasswordVisible(button, button.getAttribute('aria-pressed') !== 'true'));
  });

  // Typing in a field clears that field's error.
  [loginForm, registerForm].forEach((form) => {
    form.addEventListener('input', (event) => {
      const input = event.target;
      if (!input.name) return;
      input.removeAttribute('aria-invalid');
      const slot = form.querySelector('[data-error-for="' + CSS.escape(input.name) + '"]');
      if (slot) slot.hidden = true;
    });
  });

  loginForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    clearErrors(loginForm);
    setBusy(loginForm, true, 'SIGNING IN…');
    try {
      const user = await ApiClient.login(fieldValue(loginForm, 'login').trim(), fieldValue(loginForm, 'password'));
      loginForm.reset();
      hidePasswords(loginForm);
      showSignedIn(user);
    } catch (error) {
      showErrors(loginForm, error);
    } finally {
      setBusy(loginForm, false);
    }
  });

  registerForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    clearErrors(registerForm);
    setBusy(registerForm, true, 'CREATING…');
    try {
      const user = await ApiClient.register({
        name: fieldValue(registerForm, 'name').trim(),
        email: fieldValue(registerForm, 'email').trim(),
        username: fieldValue(registerForm, 'username').trim(),
        password: fieldValue(registerForm, 'password'),
      });
      registerForm.reset();
      hidePasswords(registerForm);
      showSignedIn(user);
    } catch (error) {
      showErrors(registerForm, error);
    } finally {
      setBusy(registerForm, false);
    }
  });

  logoutButton.addEventListener('click', async () => {
    logoutButton.disabled = true;
    try {
      await ApiClient.logout();
      selectForm('login');
      showView('forms');
    } catch (error) {
      signedInError.textContent = error.message;
      signedInError.hidden = false;
    } finally {
      logoutButton.disabled = false;
    }
  });

  // ==================== Version ====================

  // Max keeps its own changelog (version.txt); its first line names the current version.
  async function showVersion() {
    try {
      const response = await fetch('version.txt', { cache: 'no-cache' });
      if (!response.ok) return;
      const firstLine = (await response.text()).trim().split(/\r?\n/)[0].trim();
      const versionMatch = firstLine.match(/^v(\d+(?:\.\d+)*)/i);
      if (versionMatch) document.getElementById('max-version').textContent = 'MAX V' + versionMatch[1];
    } catch (error) {
      // the label stays "MAX"
    }
  }

  // ==================== Start ====================

  async function start() {
    selectForm(location.hash === '#register' ? 'register' : 'login');
    showView('checking');
    try {
      const user = await ApiClient.currentUser();
      if (user) {
        showSignedIn(user);
        return;
      }
      showView('forms');
    } catch (error) {
      showView('forms');
      showErrors(loginForm, error);
    }
  }

  start();
  showVersion();
})();
