/* ===== Max sign in (max/index.html) =====
 *
 * Sign in or create an account, then go to the home page (home.html). A visitor who is
 * already signed in goes straight there: home.html checks the session with the server.
 * Server calls go through ApiClient (js/api-client.js), form messages through MaxForms
 * (js/forms.js). Text that comes from the user or the server is written with textContent
 * only, never as HTML.
 */

(() => {
  const HOME_PAGE = 'home.html';

  const checkingView = document.getElementById('auth-checking');
  const formsView = document.getElementById('auth-forms');
  const showLoginButton = document.getElementById('show-login');
  const showRegisterButton = document.getElementById('show-register');
  const loginForm = document.getElementById('form-login');
  const registerForm = document.getElementById('form-register');
  const { clearErrors, showErrors, clearFieldErrorOnInput, setBusy, fieldValue } = MaxForms;

  // ==================== Views ====================

  function showView(view) {
    checkingView.hidden = view !== 'checking';
    formsView.hidden = view !== 'forms';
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

  // replace, not a link: the back button must not lead to the sign in form again.
  function goHome() {
    location.replace(HOME_PAGE);
  }

  // Signed in. When the browser blocks site storage the session key cannot reach the
  // next page, which would bring the visitor straight back here without a word.
  function signedIn(form) {
    if (!ApiClient.hasSavedSession()) {
      showErrors(form, { message: 'This browser blocks site storage, so Max cannot keep you signed in. Allow cookies and site data for this site, then sign in again.' });
      return;
    }
    goHome();
  }

  // ==================== Password reveal ====================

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

  // ==================== Events ====================

  showLoginButton.addEventListener('click', () => selectForm('login'));
  showRegisterButton.addEventListener('click', () => selectForm('register'));

  document.querySelectorAll('.auth-reveal').forEach((button) => {
    button.addEventListener('click', () => setPasswordVisible(button, button.getAttribute('aria-pressed') !== 'true'));
  });

  clearFieldErrorOnInput(loginForm);
  clearFieldErrorOnInput(registerForm);

  loginForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    clearErrors(loginForm);
    setBusy(loginForm, true, 'SIGNING IN…');
    try {
      await ApiClient.login(fieldValue(loginForm, 'login').trim(), fieldValue(loginForm, 'password'));
      loginForm.reset();
      hidePasswords(loginForm);
      signedIn(loginForm);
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
      await ApiClient.register({
        name: fieldValue(registerForm, 'name').trim(),
        email: fieldValue(registerForm, 'email').trim(),
        username: fieldValue(registerForm, 'username').trim(),
        password: fieldValue(registerForm, 'password'),
      });
      registerForm.reset();
      hidePasswords(registerForm);
      signedIn(registerForm);
    } catch (error) {
      showErrors(registerForm, error);
    } finally {
      setBusy(registerForm, false);
    }
  });

  // ==================== Start ====================

  // A saved session key goes straight to the home page, without waiting for the server:
  // home.html checks it, and comes back here (the key forgotten) when it was refused.
  function start() {
    if (ApiClient.hasSession()) {
      goHome();
      return;
    }
    selectForm(location.hash === '#register' ? 'register' : 'login');
    showView('forms');
  }

  start();
})();
