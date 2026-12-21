/* ===== Max settings (max/settings.html) =====
 *
 * The settings of one profile, and of the account signed in:
 *   - PROFILE: the profile's name and main currency (the same as its pencil on home).
 *   - CUSTODIANS: the banks, brokers and other institutions that hold the profile's accounts,
 *     each with how many accounts it holds. + NEW adds one; tap one to rename it, change its
 *     notes or delete it (its accounts stay, without a custodian).
 *   - ACCOUNT: who is signed in, CHANGE PROFILE (home) and SIGN OUT.
 * Server calls go through ApiClient, form messages through MaxForms.
 *
 * The profile: ?profile=<id> in the address, else the current profile. No session: the
 * sign in page. Not one of the user's profiles: home. Refresh: pull the page down; an open
 * form keeps what was typed in it. Text that comes from the user or the server is written
 * with textContent only.
 */

(() => {
  const SIGN_IN_PAGE = './';
  const HOME_PAGE = 'home.html';
  const ANNOUNCEMENT_SECONDS = 4;

  const { clearErrors, showErrors, clearFieldErrorOnInput, setBusy } = MaxForms;

  const loadingView = document.getElementById('money-loading');
  const errorView = document.getElementById('money-error');
  const contentView = document.getElementById('money-content');
  const profileForm = document.getElementById('profile-form');
  const profileStatus = document.getElementById('profile-status');
  const username = document.getElementById('user-username');
  const logoutButton = document.getElementById('logout-button');
  const listStatus = document.getElementById('list-status');
  const newButton = document.getElementById('new-button');
  const list = document.getElementById('custodian-list');
  const listEmpty = document.getElementById('list-empty');
  const form = document.getElementById('custodian-form');

  let profileId = null;
  // { user, profiles, profile, custodians, accounts } as the API answered, kept up to date
  // after each change.
  let data = null;
  let loading = false;
  let changing = false;
  // The profile form keeps what was typed while a refresh loads (cleared once it is saved).
  let profileTyped = false;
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
    document.title = 'Settings · ' + data.profile.name + ' · Liberty Finance';
    username.textContent = data.user ? data.user.username : '';

    if (!profileTyped) {
      profileForm.elements.namedItem('name').value = data.profile.name;
      setCurrency(profileForm.elements.namedItem('mainCurrency'), data.profile.mainCurrency);
    }

    newButton.setAttribute('aria-expanded', String(formOpen && !editing));
    const custodians = [...data.custodians].sort((first, second) => first.name.localeCompare(second.name));
    list.replaceChildren(...custodians.map(custodianRow));
    listEmpty.hidden = custodians.length > 0;
    form.hidden = !formOpen;
  }

  function setCurrency(select, currency) {
    if (![...select.options].some((option) => option.value === currency)) select.add(new Option(currency, currency));
    select.value = currency;
  }

  function accountCount(custodianId) {
    return data.accounts.filter((account) => account.custodianId === custodianId).length;
  }

  function accountsText(count) {
    return count === 0 ? 'NO ACCOUNTS' : count === 1 ? '1 ACCOUNT' : count + ' ACCOUNTS';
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
    setBusy(profileForm, true, 'SAVING…');
    try {
      const saved = await ApiClient.updateProfile(profileId, { name, mainCurrency });
      data.profile = saved;
      data.profiles = data.profiles.map((profile) => (profile.id === saved.id ? saved : profile));
      profileTyped = false;
      render();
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
    form.querySelector('.profile-form-title').textContent = custodian ? 'CHANGE CUSTODIAN' : 'NEW CUSTODIAN';
    form.querySelector('[type="submit"]').textContent = custodian ? 'SAVE' : 'ADD';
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
    setBusy(form, true, 'SAVING…');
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
    deleteButton.textContent = 'DELETING…';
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

  // ==================== Loading ====================

  async function start() {
    if (loading) return;
    if (!ApiClient.hasSession()) return goToSignIn();
    profileId = profileIdFromAddress() || MaxCurrentProfile.read();
    if (!profileId) return goHome();

    loading = true;
    if (!data) showView('loading');
    try {
      const [user, profiles, custodians, accounts] = await Promise.all([
        ApiClient.currentUser(),
        ApiClient.listProfiles(),
        ApiClient.listProfileData(profileId, 'custodians'),
        ApiClient.listProfileData(profileId, 'accounts'),
      ]);
      if (!user) return goToSignIn();
      const profile = profiles.find((candidate) => candidate.id === profileId);
      if (!profile) return goHome();
      MaxCurrentProfile.save(profileId);
      data = { user, profiles, profile, custodians: custodians || [], accounts: accounts || [] };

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
      showView('content');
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

  clearFieldErrorOnInput(profileForm);
  profileForm.addEventListener('input', () => {
    profileTyped = true;
  });
  profileForm.addEventListener('submit', (event) => {
    event.preventDefault();
    saveProfile();
  });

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

  // Signs out even when the server cannot be reached (see ApiClient.logout).
  logoutButton.addEventListener('click', async () => {
    logoutButton.disabled = true;
    logoutButton.textContent = 'SIGNING OUT…';
    await ApiClient.logout();
    goToSignIn();
  });

  start();
})();
