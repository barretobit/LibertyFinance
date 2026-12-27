/* ===== Max settings (settings.html) =====
 *
 * The profile, the user signed in and their data; the look and the other preferences
 * are in js/settings-preferences.js. A setting is a line with what it is now and a button; its form
 * opens under it, one at a time.
 *   - THIS PROFILE: the profile's name and main currency (the same as its pencil on home), its
 *     closed accounts (reopened on the portfolios page), SWITCH to the other profiles (home).
 *   - CUSTODIANS: the banks, brokers and other institutions that hold the profile's accounts,
 *     each with how many open accounts it holds. + NEW adds one; tap one to rename it, change its
 *     notes or delete it (its accounts stay, without a custodian).
 *   - YOUR LOGIN: the name, email and username of the user signed in, the password (a new one
 *     signs out the other devices), SIGN OUT of the other devices or of this one.
 *   - YOUR DATA: EXPORT downloads everything in all profiles as CSV files in one zip
 *     (js/export.js). DELETE EVERYTHING deletes the user with all profiles, for good; it asks for
 *     the username and the password.
 * The version at the bottom is a button, on this page only: it opens the management page
 * (mgmt.html) once Randata accepts the key typed in the form under it, or at once while the key is
 * kept. settings.html#key opens that form.
 * Server calls go through ApiClient, form messages through MaxForms. Changing or deleting the login
 * needs the current password, which is sent to the API and never kept.
 *
 * The profile: ?profile=<id> in the address, else the current profile. No session: the
 * sign in page. Not one of the user's profiles: home. Refresh: pull the page down; an open
 * form keeps what was typed in it. Text that comes from the user or the server is written
 * with textContent only.
 */

(() => {
  const SIGN_IN_PAGE = 'sign-in.html';
  const HOME_PAGE = 'home.html';
  const MANAGEMENT_PAGE = 'mgmt.html';
  const ANNOUNCEMENT_SECONDS = 4;

  const { clearErrors, showErrors, clearFieldErrorOnInput, setBusy, connectPasswordReveals, hidePasswords, fieldValue } = MaxForms;
  const SHORTEST_PASSWORD = 12;

  const loadingView = document.getElementById('money-loading');
  const errorView = document.getElementById('money-error');
  const contentView = document.getElementById('money-content');
  const profileForm = document.getElementById('profile-form');
  const profileStatus = document.getElementById('profile-status');
  const userForm = document.getElementById('user-form');
  const passwordForm = document.getElementById('password-form');
  const deleteForm = document.getElementById('delete-form');
  const loginStatus = document.getElementById('login-status');
  const dataStatus = document.getElementById('data-status');
  const otherDevicesButton = document.getElementById('other-devices-button');
  const exportButton = document.getElementById('export-button');
  const logoutButton = document.getElementById('logout-button');
  const listStatus = document.getElementById('list-status');
  const newButton = document.getElementById('new-button');
  const list = document.getElementById('custodian-list');
  const listEmpty = document.getElementById('list-empty');
  const form = document.getElementById('custodian-form');
  const versionButton = document.getElementById('max-version');
  const keyForm = document.getElementById('key-form');

  let profileId = null;
  // { user, profiles, profile, custodians, accounts } as the API answered, kept up to date
  // after each change.
  let data = null;
  let loading = false;
  let changing = false;
  // The setting whose form is open, or null. A refresh leaves it as it is, with what was typed.
  let openSettingForm = null;
  let formOpen = false;
  // The custodian being changed, or null for a new one.
  let editing = null;
  const announcementTimers = new Map();

  // ==================== Navigation ====================

  function goToSignIn() {
    location.replace(SIGN_IN_PAGE);
  }

  function goHome() {
    location.replace(HOME_PAGE);
  }

  function profileIdFromAddress() {
    return Number(new URLSearchParams(location.search).get('profile')) || null;
  }

  // ==================== Drawing ====================

  function element(tagName, className, text) {
    const node = document.createElement(tagName);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function showView(name) {
    loadingView.hidden = name !== 'loading';
    errorView.hidden = name !== 'error';
    contentView.hidden = name !== 'content';
  }

  function showLoadError(error) {
    document.getElementById('money-error-message').textContent = error.message;
    showView('error');
  }

  function showRefreshError(error) {
    const message = document.getElementById('refresh-error');
    message.textContent = error ? 'Could not refresh: ' + error.message : '';
    message.hidden = !error;
  }

  function announce(where, message) {
    clearTimeout(announcementTimers.get(where));
    where.textContent = message;
    announcementTimers.set(
      where,
      setTimeout(() => {
        where.textContent = '';
      }, ANNOUNCEMENT_SECONDS * 1000),
    );
  }

  function render() {
    if (!data) return;
    document.getElementById('profile-name').textContent = data.profile.name;
    MaxNavigation.showProfile(data);
    document.title = 'Settings · ' + data.profile.name + ' · Liberty Finance';
    setText('profile-value', data.profile.name + ' · ' + data.profile.mainCurrency);
    const closedCount = data.accounts.filter(isClosed).length;
    document.getElementById('closed-accounts-setting').hidden = closedCount === 0;
    setText('closed-accounts-value', closedCount === 1 ? '1 account, with its history.' : closedCount + ' accounts, with their history.');
    const otherNames = data.profiles.filter((profile) => profile.id !== profileId).map((profile) => profile.name);
    setText('other-profiles-value', otherNames.length ? otherNames.join(', ') : 'None yet.');

    const { user } = data;
    setText('user-name', user.name);
    setText('user-value', user.username + ' · ' + user.email);
    const profileNames = data.profiles.map((profile) => profile.name).join(', ');
    setText(
      'delete-warning',
      'This deletes the login ' + user.username + ', ' + (data.profiles.length === 1 ? 'its profile (' : 'its ' + data.profiles.length + ' profiles (') + profileNames + ') and everything in ' + (data.profiles.length === 1 ? 'it' : 'them') + '. It is gone at once and cannot be brought back. Export your data first if you may want it.',
    );

    document.querySelectorAll('[data-opens]').forEach((button) => {
      const isOpen = button.dataset.opens === openSettingForm;
      button.setAttribute('aria-expanded', String(isOpen));
      document.getElementById(button.dataset.opens).hidden = !isOpen;
    });

    newButton.setAttribute('aria-expanded', String(formOpen && !editing));
    const custodians = [...data.custodians].sort((first, second) => first.name.localeCompare(second.name));
    list.replaceChildren(...custodians.map(custodianRow));
    listEmpty.hidden = custodians.length > 0;
    form.hidden = !formOpen;
  }

  function setText(id, text) {
    document.getElementById(id).textContent = text;
  }

  function isClosed(account) {
    return Boolean(account.disabledOn) && account.disabledOn <= MaxFormat.localToday();
  }

  function setCurrency(select, currency) {
    if (![...select.options].some((option) => option.value === currency)) select.add(new Option(currency, currency));
    select.value = currency;
  }

  function accountCount(custodianId) {
    return data.accounts.filter((account) => account.custodianId === custodianId && !isClosed(account)).length;
  }

  function accountsText(count) {
    return count === 0 ? 'No accounts' : count === 1 ? '1 account' : count + ' accounts';
  }

  function custodianRow(custodian) {
    const row = element('li');
    const button = element('button', 'money-row');
    button.type = 'button';
    button.setAttribute('aria-controls', form.id);
    button.setAttribute('aria-expanded', String(formOpen && editing !== null && editing.id === custodian.id));
    const text = element('span', 'money-row-text');
    const meta = [accountsText(accountCount(custodian.id)), custodian.notes].filter(Boolean).join(' · ');
    text.append(element('span', 'money-row-name', custodian.name), element('span', 'money-row-meta', meta));
    button.append(text);
    button.addEventListener('click', () => openForm(custodian));
    row.append(button);
    return row;
  }

  // ==================== The form of a setting ====================

  // Opens the form with what is there now, and closes the one that was open; null closes it.
  function openSetting(formId) {
    openSettingForm = formId;
    [profileForm, userForm, passwordForm, deleteForm].forEach((settingForm) => {
      clearErrors(settingForm);
      settingForm.reset();
      hidePasswords(settingForm);
    });
    profileForm.elements.namedItem('name').value = data.profile.name;
    setCurrency(profileForm.elements.namedItem('mainCurrency'), data.profile.mainCurrency);
    ['name', 'email', 'username'].forEach((field) => {
      userForm.elements.namedItem(field).value = data.user[field];
    });
    passwordForm.elements.namedItem('username').value = data.user.username;
    render();
    if (formId) document.getElementById(formId).scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }

  // Runs save() for a setting's form: its button says busyText meanwhile, a refusal shows in it.
  // Answers whether it was saved.
  async function submitSetting(settingForm, busyText, save) {
    if (changing) return false;
    changing = true;
    setBusy(settingForm, true, busyText);
    try {
      await save();
      return true;
    } catch (error) {
      if (error.status === 401) goToSignIn();
      else showErrors(settingForm, error);
      return false;
    } finally {
      changing = false;
      setBusy(settingForm, false);
    }
  }

  function refuse(settingForm, field, message) {
    showErrors(settingForm, { message, fieldErrors: { [field]: message } });
    settingForm.elements.namedItem(field).focus();
  }

  // ==================== Your login ====================

  async function saveUser() {
    clearErrors(userForm);
    const details = { name: fieldValue(userForm, 'name').trim(), email: fieldValue(userForm, 'email').trim(), username: fieldValue(userForm, 'username').trim() };
    if (!fieldValue(userForm, 'currentpassword')) return refuse(userForm, 'currentpassword', 'Enter your current password.');
    const isSaved = await submitSetting(userForm, 'Saving…', async () => {
      data.user = await ApiClient.updateUser(details, fieldValue(userForm, 'currentpassword'));
    });
    if (!isSaved) return;
    openSetting(null);
    announce(loginStatus, 'Saved. Sign in with ' + data.user.username + ' or ' + data.user.email + '.');
  }

  async function savePassword() {
    clearErrors(passwordForm);
    const newPassword = fieldValue(passwordForm, 'newpassword');
    if (!fieldValue(passwordForm, 'currentpassword')) return refuse(passwordForm, 'currentpassword', 'Enter your current password.');
    if (newPassword.length < SHORTEST_PASSWORD) return refuse(passwordForm, 'newpassword', 'Enter at least ' + SHORTEST_PASSWORD + ' characters.');
    if (newPassword !== fieldValue(passwordForm, 'repeatpassword')) return refuse(passwordForm, 'repeatpassword', 'This is not the same as the new password.');
    let endedCount = 0;
    const isSaved = await submitSetting(passwordForm, 'Saving…', async () => {
      ({ endedCount } = await ApiClient.changePassword(fieldValue(passwordForm, 'currentpassword'), newPassword));
    });
    if (!isSaved) return;
    openSetting(null);
    announce(loginStatus, 'Password changed.' + (endedCount ? ' ' + devicesText(endedCount) : ''));
  }

  function devicesText(count) {
    if (count === 0) return 'No other device was signed in.';
    return count === 1 ? '1 other device was signed out.' : count + ' other devices were signed out.';
  }

  // Runs action() with `button` busy, and says in `where` how it went.
  async function runWith(button, busyText, where, action) {
    if (changing || !data) return;
    const idleText = button.textContent;
    changing = true;
    button.disabled = true;
    button.textContent = busyText;
    try {
      announce(where, await action());
    } catch (error) {
      if (error.status === 401) return goToSignIn();
      announce(where, 'That did not work: ' + error.message);
    } finally {
      changing = false;
      button.disabled = false;
      button.textContent = idleText;
    }
  }

  // ==================== Your data ====================

  async function exportEverything() {
    const [user, profiles] = await Promise.all([ApiClient.currentUser(), ApiClient.listProfiles()]);
    const profilesData = await Promise.all(profiles.map((profile) => ApiClient.loadWholeProfile(profile.id)));
    const files = MaxExport.filesOf({ name: user.name, email: user.email, username: user.username }, profilesData);
    const address = URL.createObjectURL(new Blob([MaxExport.zipOf(files, new Date())], { type: 'application/zip' }));
    const link = element('a');
    link.href = address;
    link.download = 'liberty-finance-' + MaxFormat.localToday() + '.zip';
    document.body.append(link);
    link.click();
    link.remove();
    // Once the browser has taken it.
    setTimeout(() => URL.revokeObjectURL(address), 60000);
    return 'Exported: ' + files.length + ' files in ' + link.download + '.';
  }

  async function deleteEverything() {
    clearErrors(deleteForm);
    if (fieldValue(deleteForm, 'username').trim().toLowerCase() !== data.user.username.toLowerCase()) return refuse(deleteForm, 'username', 'Type your username, ' + data.user.username + ', to go on.');
    if (!fieldValue(deleteForm, 'currentpassword')) return refuse(deleteForm, 'currentpassword', 'Enter your current password.');
    const isDeleted = await submitSetting(deleteForm, 'Deleting…', () => ApiClient.deleteUser(fieldValue(deleteForm, 'currentpassword')));
    if (!isDeleted) return;
    MaxCurrentProfile.save(null);
    goToSignIn();
  }

  // ==================== Profile ====================

  function profileNameTaken(name) {
    return data.profiles.some((profile) => profile.id !== profileId && profile.name.localeCompare(name, undefined, { sensitivity: 'base' }) === 0);
  }

  function profileNameError(message) {
    return { message, fieldErrors: { name: message } };
  }

  async function saveProfile() {
    if (changing || !data) return;
    clearErrors(profileForm);
    const name = profileForm.elements.namedItem('name').value.trim();
    const mainCurrency = profileForm.elements.namedItem('mainCurrency').value;
    if (!name) return showErrors(profileForm, profileNameError('Enter a name.'));
    if (profileNameTaken(name)) return showErrors(profileForm, profileNameError('You already have a profile named ' + name + '.'));

    changing = true;
    setBusy(profileForm, true, 'Saving…');
    try {
      const saved = await ApiClient.updateProfile(profileId, { name, mainCurrency });
      data.profile = saved;
      data.profiles = data.profiles.map((profile) => (profile.id === saved.id ? saved : profile));
      openSetting(null);
      announce(profileStatus, 'Saved: ' + saved.name + ', in ' + saved.mainCurrency + '.');
    } catch (error) {
      if (error.status === 401) return goToSignIn();
      // Deleted meanwhile (on another device, for example).
      if (error.status === 404) {
        MaxCurrentProfile.save(null);
        return goHome();
      }
      if (error.status === 409) return showErrors(profileForm, profileNameError('You already have a profile with this name.'));
      showErrors(profileForm, error);
    } finally {
      changing = false;
      setBusy(profileForm, false);
    }
  }

  // ==================== Custodians ====================

  function openForm(custodian) {
    formOpen = true;
    editing = custodian || null;
    clearErrors(form);
    form.querySelector('.profile-form-title').textContent = custodian ? 'Edit Custodian' : 'New Custodian';
    form.querySelector('[type="submit"]').textContent = custodian ? 'Save' : 'Add';
    form.querySelector('[data-delete]').hidden = !custodian;
    form.elements.namedItem('name').value = custodian ? custodian.name : '';
    form.elements.namedItem('notes').value = custodian ? custodian.notes || '' : '';
    render();
    form.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    if (!custodian) form.elements.namedItem('name').focus({ preventScroll: true });
  }

  function closeForm() {
    formOpen = false;
    editing = null;
    render();
  }

  function custodianNameTaken(name) {
    return data.custodians.some((custodian) => (!editing || custodian.id !== editing.id) && custodian.name.localeCompare(name, undefined, { sensitivity: 'base' }) === 0);
  }

  async function saveCustodian() {
    if (changing) return;
    clearErrors(form);
    const name = form.elements.namedItem('name').value.trim();
    const notes = form.elements.namedItem('notes').value.trim();
    let message = '';
    if (!name) message = 'Enter the name of the bank, broker or institution.';
    else if (custodianNameTaken(name)) message = 'There is already a custodian named ' + name + '.';
    if (message) {
      showErrors(form, { message, fieldErrors: { name: message } });
      form.elements.namedItem('name').focus();
      return;
    }

    const changed = editing;
    changing = true;
    setBusy(form, true, 'Saving…');
    try {
      const saved = changed ? await ApiClient.updateCustodian(profileId, changed.id, { name, notes }) : await ApiClient.createCustodian(profileId, { name, notes });
      const index = changed ? data.custodians.findIndex((existing) => existing.id === changed.id) : -1;
      if (index >= 0) data.custodians[index] = saved;
      else data.custodians.push(saved);
      closeForm();
      announce(listStatus, (changed ? 'Saved: ' : 'Added: ') + name + '.');
    } catch (error) {
      if (error.status === 401) return goToSignIn();
      if (error.status === 404 && changed) return forget(changed);
      showErrors(form, error);
    } finally {
      changing = false;
      setBusy(form, false);
    }
  }

  async function removeCustodian() {
    const custodian = editing;
    if (changing || !custodian) return;
    const count = accountCount(custodian.id);
    const accountsNote = count === 0 ? '' : count === 1 ? ' Its account stays, without a custodian.' : ' Its ' + count + ' accounts stay, without a custodian.';
    if (!confirm('Delete the custodian "' + custodian.name + '"?' + accountsNote + '\n\nThis cannot be undone.')) return;

    const deleteButton = form.querySelector('[data-delete]');
    const idleText = deleteButton.textContent;
    changing = true;
    deleteButton.disabled = true;
    deleteButton.textContent = 'Deleting…';
    try {
      await ApiClient.deleteCustodian(profileId, custodian.id);
      forget(custodian);
    } catch (error) {
      if (error.status === 401) return goToSignIn();
      // Deleted meanwhile (on another device, for example): gone all the same.
      if (error.status === 404) forget(custodian);
      else showErrors(form, error);
    } finally {
      changing = false;
      deleteButton.disabled = false;
      deleteButton.textContent = idleText;
    }
  }

  function forget(custodian) {
    data.custodians = data.custodians.filter((existing) => existing.id !== custodian.id);
    data.accounts = data.accounts.map((account) => (account.custodianId === custodian.id ? { ...account, custodianId: null } : account));
    closeForm();
    announce(listStatus, 'Deleted: ' + custodian.name + '.');
  }

  // ==================== The key of the management page ====================

  function showKeyForm(isOpen) {
    keyForm.hidden = !isOpen;
    keyForm.reset();
    clearErrors(keyForm);
    if (!isOpen) return;
    keyForm.scrollIntoView({ block: 'nearest' });
    keyForm.elements.namedItem('key').focus();
  }

  // The messages do not tell what the key is for.
  async function openManagement() {
    const key = fieldValue(keyForm, 'key').trim();
    if (!key) return;
    clearErrors(keyForm);
    setBusy(keyForm, true, 'Checking…');
    const answer = await MaxRandata.checkKey(key);
    setBusy(keyForm, false);
    if (answer !== 'valid') {
      const message = answer === 'invalid' ? 'Not valid' : 'Cannot be checked now. Try again later.';
      return showErrors(keyForm, { message, fieldErrors: { key: message } });
    }
    MaxRandata.saveKey(key, keyForm.elements.namedItem('remember').checked);
    showKeyForm(false);
    location.assign(MANAGEMENT_PAGE);
  }

  // ==================== Loading ====================

  async function start() {
    if (loading) return;
    if (!ApiClient.hasSession()) return goToSignIn();
    profileId = profileIdFromAddress() || MaxCurrentProfile.read();
    if (!profileId) return goHome();

    loading = true;
    if (!data) showView('loading');
    try {
      const [user, profiles, profileData] = await Promise.all([
        ApiClient.currentUser(),
        ApiClient.listProfiles(),
        ApiClient.loadProfileData(profileId, ['custodians', 'accounts']),
      ]);
      if (!user) return goToSignIn();
      MaxCurrentProfile.save(profileId);
      data = { user, profiles, ...profileData };

      // The custodian being changed: its form stays open with what was typed, unless it was
      // deleted meanwhile (on another device, for example).
      if (editing) {
        const current = data.custodians.find((custodian) => custodian.id === editing.id);
        if (current) editing = current;
        else {
          formOpen = false;
          editing = null;
        }
      }

      showRefreshError(null);
      render();
      const isFirst = contentView.hidden;
      showView('content');
      if (isFirst) {
        MaxSettingsPreferences.showPicked();
        // settings.html#cards: the browser could not go there while the page was still empty.
        const part = location.hash && document.getElementById(location.hash.slice(1));
        if (part) part.scrollIntoView();
        if (location.hash === '#key') showKeyForm(true);
      }
    } catch (error) {
      if (error.status === 401) return goToSignIn();
      if (error.status === 404) {
        MaxCurrentProfile.save(null);
        return goHome();
      }
      if (data) showRefreshError(error);
      else showLoadError(error);
    } finally {
      loading = false;
    }
  }

  // ==================== Events ====================

  document.getElementById('money-retry').addEventListener('click', start);
  MaxPullRefresh.enable({ refresh: start, isBusy: () => loading || changing });

  [
    [profileForm, saveProfile],
    [userForm, saveUser],
    [passwordForm, savePassword],
    [deleteForm, deleteEverything],
  ].forEach(([settingForm, submit]) => {
    clearFieldErrorOnInput(settingForm);
    connectPasswordReveals(settingForm);
    settingForm.addEventListener('submit', (event) => {
      event.preventDefault();
      submit();
    });
    settingForm.querySelector('[data-cancel]').addEventListener('click', () => {
      if (!changing) openSetting(null);
    });
  });
  document.querySelectorAll('[data-opens]').forEach((button) => {
    button.addEventListener('click', () => {
      if (data && !changing) openSetting(openSettingForm === button.dataset.opens ? null : button.dataset.opens);
    });
  });

  otherDevicesButton.addEventListener('click', () => runWith(otherDevicesButton, 'Signing Out…', loginStatus, async () => devicesText((await ApiClient.endOtherSessions()).endedCount)));
  exportButton.addEventListener('click', () => runWith(exportButton, 'Exporting…', dataStatus, exportEverything));

  newButton.addEventListener('click', () => {
    if (!data) return;
    if (formOpen && !editing) closeForm();
    else openForm(null);
  });

  clearFieldErrorOnInput(form);
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    saveCustodian();
  });
  form.querySelector('[data-cancel]').addEventListener('click', closeForm);
  form.querySelector('[data-delete]').addEventListener('click', removeCustodian);

  versionButton.addEventListener('click', () => {
    if (MaxRandata.readKey()) location.assign(MANAGEMENT_PAGE);
    else showKeyForm(keyForm.hidden);
  });
  clearFieldErrorOnInput(keyForm);
  keyForm.addEventListener('submit', (event) => {
    event.preventDefault();
    openManagement();
  });
  keyForm.querySelector('[data-cancel]').addEventListener('click', () => showKeyForm(false));

  // Signs out even when the server cannot be reached (see ApiClient.logout).
  logoutButton.addEventListener('click', async () => {
    logoutButton.disabled = true;
    logoutButton.textContent = 'Signing Out…';
    await MaxPreferencesSync.save();
    await ApiClient.logout();
    goToSignIn();
  });

  // Numbers written another way (js/preferences.js).
  MaxPreferences.onChange(() => {
    if (data) render();
  });

  start();
})();
