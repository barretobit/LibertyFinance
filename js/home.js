/* ===== Max home (home.html) =====
 *
 * The landing page after sign in, kept short: a greeting, the user's profiles and who is
 * signed in.
 *   - profiles: list, create, rename or change the main currency, delete; each row shows
 *     the name and the main currency's code, and a pencil button opens the form to edit it.
 *     NEW PROFILE is the last row; the form takes its place while it is open
 *   - tap a profile to open its dashboard (dashboard.html); the current profile
 *     (js/current-profile.js), the first one when none was chosen yet, is marked for screen
 *     readers. All rows look alike, with a heartbeat (js/home-buttons.js)
 *   - the game: a link to game.html, with a market that moves (js/home-buttons.js)
 *   - account: the username, sign out
 *   - refresh: pull the page down (js/pull-refresh.js in the installed app; a browser tab
 *     has its own, which loads the page again). What is on screen stays while it loads, and
 *     an open profile form keeps what was typed in it.
 * No session, or one the server refuses: back to the sign in page (sign-in.html).
 * Server calls go through ApiClient (js/api-client.js), form messages through MaxForms
 * (js/forms.js). Text that comes from the user or the server is written with textContent
 * only, never as HTML.
 */

(() => {
  const SIGN_IN_PAGE = 'sign-in.html';
  const DEFAULT_CURRENCY = 'CHF';
  const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';
  const ANNOUNCEMENT_SECONDS = 4;

  const loadingView = document.getElementById('home-loading');
  const errorView = document.getElementById('home-error');
  const contentView = document.getElementById('home-content');
  const profileList = document.getElementById('profile-list');
  const profilesEmpty = document.getElementById('profiles-empty');
  const profilesStatus = document.getElementById('profiles-status');
  const newProfileButton = document.getElementById('new-profile-button');
  const profileForm = document.getElementById('profile-form');
  const profileFormTitle = document.getElementById('profile-form-title');
  const profileCancelButton = document.getElementById('profile-cancel');
  const profileDeleteButton = document.getElementById('profile-delete');
  const logoutButton = document.getElementById('logout-button');
  const { clearErrors, showErrors, clearFieldErrorOnInput, setBusy, fieldValue } = MaxForms;

  let profiles = [];
  let currentProfileId = null;
  // null: the form creates a new profile; otherwise the id of the profile being edited.
  let editingProfileId = null;
  let announcementTimer = null;
  let loading = false;
  // True while a profile is created, saved or deleted: a pull to refresh does nothing then.
  let changing = false;

  // ==================== Session ====================

  // replace, not a link: the back button must not lead to a page that needs a session.
  function goToSignIn() {
    location.replace(SIGN_IN_PAGE);
  }

  // A refused session key is already forgotten by ApiClient: sign in again.
  function isSessionRefused(error) {
    return error && error.status === 401;
  }

  // ==================== Views ====================

  function showView(view) {
    loadingView.hidden = view !== 'loading';
    errorView.hidden = view !== 'error';
    contentView.hidden = view !== 'content';
  }

  function showLoadError(error) {
    document.getElementById('home-error-message').textContent = error.message;
    showView('error');
  }

  // error: why a refresh failed, or null to hide the message.
  function showRefreshError(error) {
    const message = document.getElementById('refresh-error');
    message.textContent = error ? 'Could not refresh: ' + error.message : '';
    message.hidden = !error;
  }

  // A short message under the profiles title, read out by screen readers.
  function announce(message) {
    clearTimeout(announcementTimer);
    profilesStatus.textContent = message;
    announcementTimer = setTimeout(() => {
      profilesStatus.textContent = '';
    }, ANNOUNCEMENT_SECONDS * 1000);
  }

  // ==================== Greeting ====================

  function greetingFor(hour) {
    if (hour >= 5 && hour < 12) return 'Good Morning';
    if (hour >= 12 && hour < 18) return 'Good Afternoon';
    return 'Good Evening';
  }

  function showGreeting(user) {
    const firstName = String(user.name || '').trim().split(/\s+/)[0] || user.username;
    document.getElementById('greeting').textContent = greetingFor(new Date().getHours()) + ', ' + firstName;
  }

  function showAccount(user) {
    document.getElementById('user-username').textContent = user.username;
  }

  // ==================== Current profile ====================

  function saveCurrentProfileId(profileId) {
    currentProfileId = profileId;
    MaxCurrentProfile.save(profileId);
  }

  // The chosen profile when it still exists, otherwise the first one (or none).
  function settleCurrentProfile() {
    const chosenId = currentProfileId || MaxCurrentProfile.read();
    const chosen = profiles.find((profile) => profile.id === chosenId) || profiles[0];
    saveCurrentProfileId(chosen ? chosen.id : null);
  }

  // ==================== Profiles list ====================

  function findProfile(profileId) {
    return profiles.find((profile) => profile.id === profileId);
  }

  function sortProfiles() {
    profiles.sort((first, second) => first.name.localeCompare(second.name, undefined, { sensitivity: 'base' }));
  }

  function element(tagName, className, text) {
    const node = document.createElement(tagName);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  // A pencil drawn with lines in the button's color: the EDIT button of a profile.
  function pencilIcon() {
    const icon = document.createElementNS(SVG_NAMESPACE, 'svg');
    icon.setAttribute('viewBox', '0 0 24 24');
    icon.setAttribute('aria-hidden', 'true');
    icon.setAttribute('focusable', 'false');
    const path = document.createElementNS(SVG_NAMESPACE, 'path');
    path.setAttribute('d', 'M4 20h4L19 9l-4-4L4 16v4zM13 7l4 4');
    icon.append(path);
    return icon;
  }

  function profileItem(profile) {
    const isCurrent = profile.id === currentProfileId;
    const item = element('li', 'profile-item');

    // A link: it opens the profile's dashboard, which makes it the current profile.
    const card = element('a', 'profile-card');
    card.href = dashboardAddress(profile.id);
    card.dataset.profileId = String(profile.id);
    if (isCurrent) card.setAttribute('aria-current', 'true');
    // Array.from: the first character even when it is an emoji or another surrogate pair.
    const initial = element('span', 'profile-initial', (Array.from(profile.name.trim())[0] || '?').toUpperCase());
    initial.setAttribute('aria-hidden', 'true');
    card.append(initial, element('span', 'profile-name', profile.name), element('span', 'profile-currency', profile.mainCurrency));

    const editButton = element('button', 'profile-edit');
    editButton.append(pencilIcon());
    editButton.type = 'button';
    editButton.dataset.profileId = String(profile.id);
    editButton.setAttribute('aria-label', 'Edit ' + profile.name);
    editButton.setAttribute('aria-controls', 'profile-form');
    editButton.setAttribute('aria-expanded', String(!profileForm.hidden && profile.id === editingProfileId));

    item.append(MaxHomeButtons.pulse(), card, editButton);
    return item;
  }

  function renderProfiles() {
    profileList.replaceChildren(...profiles.map(profileItem));
    profileList.hidden = profiles.length === 0;
    profilesEmpty.hidden = profiles.length > 0;
  }

  function dashboardAddress(profileId) {
    return 'dashboard.html?profile=' + encodeURIComponent(String(profileId));
  }

  // The list is drawn again after every change: put the keyboard focus back on the profile.
  function focusProfileCard(profileId) {
    const card = profileList.querySelector('.profile-card[data-profile-id="' + profileId + '"]');
    if (card) card.focus({ preventScroll: true });
  }

  // ==================== Profile form ====================

  // profile: the one to edit, or nothing for a new profile. moveFocus: false when the form
  // opens on its own (no profile yet): focusing a field would pop up the phone's keyboard.
  function openProfileForm(profile, moveFocus = true) {
    editingProfileId = profile ? profile.id : null;
    profileForm.reset();
    clearErrors(profileForm);
    profileFormTitle.textContent = profile ? 'Edit Profile' : 'New Profile';
    document.getElementById('profile-submit').textContent = profile ? 'Save' : 'Create';
    profileForm.elements.namedItem('name').value = profile ? profile.name : '';
    const current = findProfile(currentProfileId);
    profileForm.elements.namedItem('mainCurrency').value = profile ? profile.mainCurrency : current ? current.mainCurrency : DEFAULT_CURRENCY;
    profileDeleteButton.hidden = !profile;
    profileForm.hidden = false;
    markOpenFormButton();
    if (moveFocus) {
      profileForm.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      profileForm.elements.namedItem('name').focus({ preventScroll: true });
    }
  }

  function closeProfileForm() {
    profileForm.hidden = true;
    editingProfileId = null;
    markOpenFormButton();
  }

  // NEW PROFILE gives its place to the open form. The EDIT button of the profile being
  // edited shows as pressed, so it is clear which profile the form below the list changes.
  function markOpenFormButton() {
    newProfileButton.hidden = !profileForm.hidden;
    profileList.querySelectorAll('.profile-edit').forEach((button) => {
      button.setAttribute('aria-expanded', String(!profileForm.hidden && Number(button.dataset.profileId) === editingProfileId));
    });
  }

  // The database refuses two profiles of one user with the same name, whatever the case.
  function nameTaken(name) {
    return profiles.some((profile) => profile.id !== editingProfileId && profile.name.localeCompare(name, undefined, { sensitivity: 'base' }) === 0);
  }

  function nameError(message) {
    return { message, fieldErrors: { name: message } };
  }

  async function saveProfile() {
    const name = fieldValue(profileForm, 'name').trim();
    const details = { name, mainCurrency: fieldValue(profileForm, 'mainCurrency') };
    if (!name) return showErrors(profileForm, nameError('Enter a name.'));
    if (nameTaken(name)) return showErrors(profileForm, nameError('You already have a profile named ' + name + '.'));

    const isNew = editingProfileId === null;
    setBusy(profileForm, true, isNew ? 'Creating…' : 'Saving…');
    changing = true;
    try {
      let saved;
      if (isNew) {
        saved = await ApiClient.createProfile(details);
        profiles.push(saved);
        saveCurrentProfileId(saved.id);
        announce(saved.name + ' created. It is now your current profile.');
      } else {
        saved = await ApiClient.updateProfile(editingProfileId, details);
        profiles = profiles.map((profile) => (profile.id === saved.id ? saved : profile));
        announce(saved.name + ' saved.');
      }
      sortProfiles();
      closeProfileForm();
      renderProfiles();
      focusProfileCard(saved.id);
    } catch (error) {
      handleProfileError(error);
    } finally {
      changing = false;
      setBusy(profileForm, false);
    }
  }

  async function deleteProfile() {
    const profile = findProfile(editingProfileId);
    if (!profile) return;
    const question = 'Delete the profile "' + profile.name + '" with everything in it (portfolios, accounts, transactions, goals and the rest)?\n\nThis cannot be undone.';
    if (!confirm(question)) return;

    profileDeleteButton.disabled = true;
    profileDeleteButton.textContent = 'Deleting…';
    changing = true;
    try {
      await ApiClient.deleteProfile(profile.id);
      removeProfile(profile.id);
      announce(profile.name + ' deleted.');
    } catch (error) {
      handleProfileError(error);
    } finally {
      changing = false;
      profileDeleteButton.disabled = false;
      profileDeleteButton.textContent = 'Delete Profile';
    }
  }

  function removeProfile(profileId) {
    profiles = profiles.filter((profile) => profile.id !== profileId);
    closeProfileForm();
    settleCurrentProfile();
    renderProfiles();
    if (profiles.length === 0) openProfileForm(null, false);
  }

  function handleProfileError(error) {
    if (isSessionRefused(error)) return goToSignIn();
    // Deleted meanwhile (on another device, for example).
    if (error.status === 404 && editingProfileId !== null) {
      const name = (findProfile(editingProfileId) || {}).name || 'This Profile';
      removeProfile(editingProfileId);
      announce(name + ' no longer exists.');
      return;
    }
    if (error.status === 409) return showErrors(profileForm, nameError('You already have a profile with this name.'));
    showErrors(profileForm, error);
  }

  // ==================== Events ====================

  profileList.addEventListener('click', (event) => {
    // Profile cards are links to the dashboard: only the EDIT buttons are handled here.
    const button = event.target.closest('.profile-edit');
    if (button) openProfileForm(findProfile(Number(button.dataset.profileId)));
  });

  newProfileButton.addEventListener('click', () => openProfileForm(null));

  profileCancelButton.addEventListener('click', () => {
    const editedId = editingProfileId;
    closeProfileForm();
    // Back to where the user was: the profile's EDIT button, or NEW PROFILE.
    const origin = editedId !== null ? profileList.querySelector('.profile-edit[data-profile-id="' + editedId + '"]') : newProfileButton;
    if (origin) origin.focus();
  });

  clearFieldErrorOnInput(profileForm);

  profileForm.addEventListener('submit', (event) => {
    event.preventDefault();
    clearErrors(profileForm);
    saveProfile();
  });

  profileDeleteButton.addEventListener('click', deleteProfile);

  // Signs out even when the server cannot be reached (see ApiClient.logout).
  logoutButton.addEventListener('click', async () => {
    logoutButton.disabled = true;
    logoutButton.textContent = 'Signing Out…';
    await MaxPreferencesSync.save();
    await ApiClient.logout();
    goToSignIn();
  });

  document.getElementById('home-retry').addEventListener('click', start);

  // The installed app has no browser pull to refresh: pulling the page down loads it again.
  MaxPullRefresh.enable({ refresh: start, isBusy: () => loading || changing });

  // ==================== Start ====================

  // The first load, TRY AGAIN and pull to refresh. A refresh keeps the page on screen
  // meanwhile, and when it fails, says why above it.
  async function start() {
    if (loading) return;
    if (!ApiClient.hasSession()) return goToSignIn();
    const isRefresh = !contentView.hidden;
    loading = true;
    if (!isRefresh) showView('loading');
    try {
      const [user, loadedProfiles] = await Promise.all([ApiClient.currentUser(), ApiClient.listProfiles()]);
      if (!user) return goToSignIn();
      profiles = loadedProfiles || [];
      sortProfiles();
      settleCurrentProfile();
      showGreeting(user);
      showAccount(user);
      showRefreshError(null);
      // A refresh leaves an open form as it is, unless the profile it edits is gone.
      if (!isRefresh || (editingProfileId !== null && !findProfile(editingProfileId))) closeProfileForm();
      renderProfiles();
      if (profiles.length === 0 && profileForm.hidden) openProfileForm(null, false);
      showView('content');
    } catch (error) {
      if (isSessionRefused(error)) return goToSignIn();
      if (isRefresh) showRefreshError(error);
      else showLoadError(error);
    } finally {
      loading = false;
    }
  }

  start();
  MaxHomeButtons.fillGameButton(document.getElementById('game-button'));
})();
