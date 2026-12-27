/* ===== Max sign in (sign-in.html) =====
 *
 * Sign in or create an account, then go to the home page (home.html). Whoever does not know the
 * app yet comes from the landing page (index.html). A visitor who is
 * already signed in goes straight there: home.html checks the session with the server.
 * Server calls go through ApiClient (js/api-client.js), form messages through MaxForms
 * (js/forms.js). Text that comes from the user or the server is written with textContent
 * only, never as HTML.
 */

(() => {
  const HOME_PAGE = 'home.html';
  // Where the last profile opens at once, for those who asked for it in the settings.
  const DASHBOARD_PAGE = 'dashboard.html';

  const checkingView = document.getElementById('auth-checking');
  const formsView = document.getElementById('auth-forms');
  const showLoginButton = document.getElementById('show-login');
  const showRegisterButton = document.getElementById('show-register');
  const loginForm = document.getElementById('form-login');
  const registerForm = document.getElementById('form-register');
  const { clearErrors, showErrors, clearFieldErrorOnInput, setBusy, connectPasswordReveals, hidePasswords, fieldValue } = MaxForms;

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
    const opensLastProfile = MaxPreferences.current().startPage === 'dashboard' && MaxCurrentProfile.read();
    location.replace(opensLastProfile ? DASHBOARD_PAGE : HOME_PAGE);
  }

  // Signed in. When the browser blocks site storage the session key cannot reach the
  // next page, which would bring the visitor straight back here without a word.
  async function signedIn(form) {
    if (!ApiClient.hasSavedSession()) {
      showErrors(form, { message: 'This browser blocks site storage, so Liberty Finance cannot keep you signed in. Allow cookies and site data for this site, then sign in again.' });
      return;
    }
    // The look of this login for the next page, and whether it opens the last profile.
    await MaxPreferencesSync.signedIn();
    goHome();
  }

  // ==================== Events ====================

  showLoginButton.addEventListener('click', () => selectForm('login'));
  showRegisterButton.addEventListener('click', () => selectForm('register'));

  connectPasswordReveals(loginForm);
  connectPasswordReveals(registerForm);

  clearFieldErrorOnInput(loginForm);
  clearFieldErrorOnInput(registerForm);

  loginForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    clearErrors(loginForm);
    setBusy(loginForm, true, 'Signing In…');
    try {
      await ApiClient.login(fieldValue(loginForm, 'login').trim(), fieldValue(loginForm, 'password'));
      loginForm.reset();
      hidePasswords(loginForm);
      await signedIn(loginForm);
    } catch (error) {
      showErrors(loginForm, error);
    } finally {
      setBusy(loginForm, false);
    }
  });

  registerForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    clearErrors(registerForm);
    setBusy(registerForm, true, 'Creating…');
    try {
      await ApiClient.register({
        name: fieldValue(registerForm, 'name').trim(),
        email: fieldValue(registerForm, 'email').trim(),
        username: fieldValue(registerForm, 'username').trim(),
        password: fieldValue(registerForm, 'password'),
      });
      registerForm.reset();
      hidePasswords(registerForm);
      await signedIn(registerForm);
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
