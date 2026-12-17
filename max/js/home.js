/* ===== Max home (max/home.html) =====
 *
 * The landing page after sign in: a greeting, the user's profiles and their account.
 *   - profiles: list, create, rename or change the main currency, delete
 *   - tap a profile to open its dashboard (dashboard.html); the current profile
 *     (js/current-profile.js) is marked, the first one when none was chosen yet
 *   - account: who is signed in, sign out
 * No session, or one the server refuses: back to the sign in page (index.html).
 * Server calls go through ApiClient (js/api-client.js), form messages through MaxForms
 * (js/forms.js). Text that comes from the user or the server is written with textContent
 * only, never as HTML.
 */

(() => {
  const SIGN_IN_PAGE = './';
  const DEFAULT_CURRENCY = 'CHF';
  const ANNOUNCEMENT_SECONDS = 4;

  const loadingView = document.getElementById('home-loading');
  const errorView = document.getElementById('home-error');
  const contentView = document.getElementById('home-content');
  const profileList = document.getElementById('profile-list');
  const profilesEmpty = document.getElementById('profiles-empty');
  const profilesNote = document.getElementById('profiles-note');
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
    if (hour >= 5 && hour < 12) return 'Good morning';
    if (hour >= 12 && hour < 18) return 'Good afternoon';
    return 'Good evening';
  }

  function showGreeting(user) {
    const now = new Date();
    const firstName = String(user.name || '').trim().split(/\s+/)[0] || user.username;
    document.getElementById('today').textContent = now.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
    document.getElementById('greeting').textContent = greetingFor(now.getHours()) + ', ' + firstName;
  }

  function showAccount(user) {
    document.getElementById('user-name').textContent = user.name;
    document.getElementById('user-username').textContent = user.username;
    document.getElementById('user-email').textContent = user.email;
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

  // "CHF · Swiss Franc": the text of the currency in the form's list, or just the code
  // for a currency the list does not have.
  function currencyLabel(currencyCode) {
    const option = Array.from(profileForm.elements.namedItem('mainCurrency').options).find((item) => item.value === currencyCode);
    return option ? option.textContent : currencyCode;
  }

  function element(tagName, className, text) {
    const node = document.createElement(tagName);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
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
    const details = element('span', 'profile-meta');
    if (isCurrent) details.append(element('span', 'profile-current-tag', 'CURRENT'));
    details.append(element('span', '', currencyLabel(profile.mainCurrency)));
    const text = element('span', 'profile-text');
    text.append(element('span', 'profile-name', profile.name), details);
    card.append(initial, text);

    const editButton = element('button', 'profile-edit', 'EDIT');
    editButton.type = 'button';
    editButton.dataset.profileId = String(profile.id);
    editButton.setAttribute('aria-label', 'Edit ' + profile.name);
    editButton.setAttribute('aria-controls', 'profile-form');
    editButton.setAttribute('aria-expanded', String(!profileForm.hidden && profile.id === editingProfileId));

    item.append(card, editButton);
    return item;
  }

  function renderProfiles() {
    profileList.replaceChildren(...profiles.map(profileItem));
    profileList.hidden = profiles.length === 0;
    profilesEmpty.hidden = profiles.length > 0;
    profilesNote.hidden = profiles.length === 0;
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
    profileFormTitle.textContent = profile ? 'EDIT PROFILE' : 'NEW PROFILE';
    document.getElementById('profile-submit').textContent = profile ? 'SAVE' : 'CREATE';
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

  // The button that opened the form shows as pressed: + NEW, or the EDIT of the profile
  // being edited, so it is clear which profile the form below the list changes.
  function markOpenFormButton() {
    newProfileButton.setAttribute('aria-expanded', String(!profileForm.hidden && editingProfileId === null));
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
    setBusy(profileForm, true, isNew ? 'CREATING…' : 'SAVING…');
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
      setBusy(profileForm, false);
    }
  }

  async function deleteProfile() {
    const profile = findProfile(editingProfileId);
    if (!profile) return;
    const question = 'Delete the profile "' + profile.name + '" with everything in it (portfolios, accounts, transactions, goals and the rest)?\n\nThis cannot be undone.';
    if (!confirm(question)) return;

    profileDeleteButton.disabled = true;
    profileDeleteButton.textContent = 'DELETING…';
    try {
      await ApiClient.deleteProfile(profile.id);
      removeProfile(profile.id);
      announce(profile.name + ' deleted.');
    } catch (error) {
      handleProfileError(error);
    } finally {
      profileDeleteButton.disabled = false;
      profileDeleteButton.textContent = 'DELETE PROFILE';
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
      const name = (findProfile(editingProfileId) || {}).name || 'This profile';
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
    // Back to where the user was: the profile's EDIT button, or + NEW.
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
    logoutButton.textContent = 'SIGNING OUT…';
    await ApiClient.logout();
    goToSignIn();
  });

  document.getElementById('home-retry').addEventListener('click', start);

  // ==================== Start ====================

  async function start() {
    if (!ApiClient.hasSession()) return goToSignIn();
    showView('loading');
    try {
      const [user, loadedProfiles] = await Promise.all([ApiClient.currentUser(), ApiClient.listProfiles()]);
      if (!user) return goToSignIn();
      profiles = loadedProfiles || [];
      sortProfiles();
      settleCurrentProfile();
      showGreeting(user);
      showAccount(user);
      closeProfileForm();
      renderProfiles();
      if (profiles.length === 0) openProfileForm(null, false);
      showView('content');
    } catch (error) {
      if (isSessionRefused(error)) return goToSignIn();
      showLoadError(error);
    }
  }

  start();
})();
