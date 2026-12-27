/* ===== Max debts (debts.html) =====
 *
 * One profile's debts: what the user owes (direction 'owe') and what is owed to them
 * (direction 'owed').
 *   - the totals card: I OWE, OWED TO ME and the balance, in the main currency; amounts in
 *     another currency are converted at today's rates (MaxMarket), 1:1 until they load.
 *   - the list: what the user owes first, then what is owed to them, the latest first.
 *     Tap one to change or delete it; + NEW adds one. The form opens above the list.
 * Server calls go through ApiClient, form messages through MaxForms.
 *
 * The profile: ?profile=<id> in the address, else the current profile. No session: the
 * sign in page. Not one of the user's profiles: home. Refresh: pull the page down.
 * Text that comes from the user or the server is written with textContent only.
 */

(() => {
  const SIGN_IN_PAGE = 'sign-in.html';
  const HOME_PAGE = 'home.html';
  const CURRENCIES = ['CHF', 'EUR', 'USD', 'GBP', 'JPY'];
  const ANNOUNCEMENT_SECONDS = 4;
  const AMOUNT_DECIMALS = 4;
  const LARGEST_AMOUNT = 1e15;

  const { localToday, money, signedMoney, dayLabel } = MaxFormat;
  const { clearErrors, showErrors, clearFieldErrorOnInput, setBusy } = MaxForms;

  const loadingView = document.getElementById('money-loading');
  const errorView = document.getElementById('money-error');
  const contentView = document.getElementById('money-content');
  const figures = document.getElementById('debt-figures');
  const ratesStatus = document.getElementById('rates-status');
  const listStatus = document.getElementById('list-status');
  const listError = document.getElementById('list-error');
  const newButton = document.getElementById('new-button');
  const list = document.getElementById('money-list');
  const listEmpty = document.getElementById('list-empty');
  const form = document.getElementById('debt-form');

  let profileId = null;
  // { profile, debts }: as the API answered, kept up to date after each change.
  let data = null;
  let rates = null;
  let ratesState = 'none';
  let loading = false;
  let changing = false;
  let formOpen = false;
  let editing = null;
  let announcementTimer = null;
  const missingRates = new Set();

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

  function announce(message) {
    clearTimeout(announcementTimer);
    listStatus.textContent = message;
    announcementTimer = setTimeout(() => {
      listStatus.textContent = '';
    }, ANNOUNCEMENT_SECONDS * 1000);
  }

  function showListError(message) {
    listError.textContent = message;
    listError.hidden = !message;
  }

  function isOwedToMe(debt) {
    return debt.direction === 'owed';
  }

  function inMainCurrency(amount, currency) {
    const mainCurrency = data.profile.mainCurrency;
    if (currency === mainCurrency) return amount;
    const factor = rates ? rates.rate(currency, mainCurrency) : null;
    if (factor != null) return amount * factor;
    missingRates.add(currency);
    return amount;
  }

  function render() {
    if (!data) return;
    const mainCurrency = data.profile.mainCurrency;
    document.getElementById('profile-name').textContent = data.profile.name;
    MaxNavigation.showProfile(data);
    document.title = 'Debts · ' + data.profile.name + ' · Liberty Finance';

    missingRates.clear();
    let owe = 0;
    let owed = 0;
    data.debts.forEach((debt) => {
      const amount = inMainCurrency(debt.amount, debt.currency);
      if (isOwedToMe(debt)) owed += amount;
      else owe += amount;
    });
    renderFigures(owe, owed, mainCurrency);
    renderRatesStatus();

    newButton.setAttribute('aria-expanded', String(formOpen && !editing));
    renderList();
    form.hidden = !formOpen;
  }

  function renderFigures(owe, owed, mainCurrency) {
    const withoutCents = { cents: false };
    const balance = owed - owe;
    document.getElementById('debt-sides').hidden = owe + owed === 0;
    Object.entries({ 'debt-side-owe': owe, 'debt-side-owed': owed }).forEach(([id, amount]) => {
      const side = document.getElementById(id);
      side.hidden = amount === 0;
      side.style.flexGrow = String(amount / (owe + owed || 1));
    });
    const items = [
      ['I Owe', money(owe, mainCurrency, withoutCents), owe > 0 ? 'amount-out' : ''],
      ['Owed to Me', money(owed, mainCurrency, withoutCents), owed > 0 ? 'amount-in' : ''],
      ['Balance', signedMoney(balance, mainCurrency, withoutCents), balance > 0 ? 'amount-in' : balance < 0 ? 'amount-out' : ''],
    ];
    figures.replaceChildren(
      ...items.map(([label, value, className]) => {
        const figure = element('div', 'dashboard-figure');
        const description = element('dd', '', value);
        if (className) description.classList.add(className);
        figure.append(element('dt', '', label), description);
        return figure;
      }),
    );
  }

  function renderRatesStatus() {
    let message = '';
    const needsRates = data.debts.some((debt) => debt.currency !== data.profile.mainCurrency);
    if (needsRates) {
      if (ratesState === 'loading' && !rates) message = 'Loading exchange rates… Other currencies count 1:1 until then.';
      else if (!rates) message = 'Exchange rates could not be loaded: other currencies count 1:1.';
      else if (missingRates.size) message = 'No rate for ' + [...missingRates].join(', ') + ': counted 1:1.';
    }
    ratesStatus.textContent = message;
    ratesStatus.hidden = !message;
    ratesStatus.classList.toggle('dashboard-rates-warning', Boolean(message));
  }

  function debtRow(debt) {
    const row = element('li');
    const button = element('button', 'money-row');
    button.type = 'button';
    button.setAttribute('aria-controls', form.id);
    button.setAttribute('aria-expanded', String(formOpen && editing !== null && editing.id === debt.id));
    const text = element('span', 'money-row-text');
    const meta = [debt.person, dayLabel(debt.date, localToday()), debt.notes].filter(Boolean).join(' · ');
    text.append(element('span', 'money-row-name', debt.description), element('span', 'money-row-meta', meta));
    const amount = element('span', 'money-row-amount', money(debt.amount, debt.currency));
    amount.classList.add(isOwedToMe(debt) ? 'amount-in' : 'amount-out');
    button.append(text, amount);
    button.addEventListener('click', () => openForm(debt));
    row.append(button);
    return row;
  }

  function group(title, debts) {
    const groupItem = element('li', 'money-month');
    const head = element('div', 'money-month-head');
    const total = debts.reduce((sum, debt) => sum + inMainCurrency(debt.amount, debt.currency), 0);
    head.append(element('h3', 'money-month-name', title), element('span', 'money-month-total', money(total, data.profile.mainCurrency, { cents: false })));
    const rows = element('ul', 'money-rows');
    rows.append(...debts.map(debtRow));
    groupItem.append(head, rows);
    return groupItem;
  }

  function renderList() {
    const latestFirst = (first, second) => String(second.date).localeCompare(String(first.date)) || second.id - first.id;
    const owe = data.debts.filter((debt) => !isOwedToMe(debt)).sort(latestFirst);
    const owed = data.debts.filter(isOwedToMe).sort(latestFirst);
    const groups = [];
    if (owe.length) groups.push(group('I Owe', owe));
    if (owed.length) groups.push(group('Owed to Me', owed));
    list.replaceChildren(...groups);
    listEmpty.hidden = data.debts.length > 0;
  }

  // ==================== The form ====================

  function fillSelect(select, options) {
    select.replaceChildren(...options.map(([value, text]) => new Option(text, value)));
  }

  function setCurrency(select, currency) {
    if (![...select.options].some((option) => option.value === currency)) select.add(new Option(currency, currency));
    select.value = currency;
  }

  function openForm(debt) {
    formOpen = true;
    editing = debt || null;
    clearErrors(form);
    showListError('');
    form.querySelector('.profile-form-title').textContent = debt ? 'Edit Debt' : 'New Debt';
    form.querySelector('[type="submit"]').textContent = debt ? 'Save' : 'Add';
    form.querySelector('[data-delete]').hidden = !debt;
    const fields = form.elements;
    fields.namedItem('direction').value = debt ? (isOwedToMe(debt) ? 'owed' : 'owe') : 'owe';
    fields.namedItem('description').value = debt ? debt.description : '';
    fields.namedItem('person').value = debt ? debt.person || '' : '';
    setCurrency(fields.namedItem('currency'), debt ? debt.currency : data.profile.mainCurrency);
    fields.namedItem('amount').value = debt ? String(debt.amount) : '';
    fields.namedItem('date').value = debt ? debt.date : localToday();
    fields.namedItem('notes').value = debt ? debt.notes || '' : '';
    render();
    form.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    if (!debt) fields.namedItem('description').focus({ preventScroll: true });
  }

  function closeForm() {
    formOpen = false;
    editing = null;
    render();
  }

  // Same reading as the incomes and expenses forms: "1'250.50", "1.250,50" and "1250.5" are all 1250.5.
  function parseAmount(text) {
    let cleaned = text.trim().replace(/[\s'’]/g, '');
    const lastComma = cleaned.lastIndexOf(',');
    const lastDot = cleaned.lastIndexOf('.');
    const commaCount = cleaned.split(',').length - 1;
    if (lastComma > lastDot && (lastDot >= 0 || commaCount === 1)) cleaned = cleaned.replace(/\./g, '').replace(',', '.');
    else cleaned = cleaned.replace(/,/g, '');
    if (!/^\d+(\.\d+)?$/.test(cleaned)) return null;
    const factor = 10 ** AMOUNT_DECIMALS;
    const amount = Math.round(Number(cleaned) * factor) / factor;
    return amount > 0 && amount < LARGEST_AMOUNT ? amount : null;
  }

  function debtFromForm() {
    const fields = form.elements;
    const fieldErrors = {};
    const description = fields.namedItem('description').value.trim();
    const amount = parseAmount(fields.namedItem('amount').value);
    const date = fields.namedItem('date').value;
    if (!description) fieldErrors.description = 'Enter what the debt is for.';
    if (amount === null) fieldErrors.amount = 'Enter an amount above 0, for example 1250.50.';
    if (!date) fieldErrors.date = 'Pick the date of the debt.';
    if (Object.keys(fieldErrors).length) return { fieldErrors };
    return {
      debt: {
        description,
        person: fields.namedItem('person').value.trim(),
        direction: fields.namedItem('direction').value,
        amount,
        currency: fields.namedItem('currency').value,
        date,
        notes: fields.namedItem('notes').value.trim(),
      },
    };
  }

  async function save() {
    if (changing) return;
    clearErrors(form);
    const { debt, fieldErrors } = debtFromForm();
    if (fieldErrors) {
      showErrors(form, { message: 'Please check the highlighted fields.', fieldErrors });
      form.elements.namedItem(Object.keys(fieldErrors)[0]).focus();
      return;
    }

    const changed = editing;
    changing = true;
    setBusy(form, true, 'Saving…');
    try {
      const saved = changed ? await ApiClient.updateDebt(profileId, changed.id, debt) : await ApiClient.createDebt(profileId, debt);
      const index = changed ? data.debts.findIndex((existing) => existing.id === changed.id) : -1;
      if (index >= 0) data.debts[index] = saved;
      else data.debts.push(saved);
      closeForm();
      announce((changed ? 'Saved: ' : 'Added: ') + debt.description + '.');
    } catch (error) {
      if (error.status === 401) return goToSignIn();
      showErrors(form, error);
    } finally {
      changing = false;
      setBusy(form, false);
    }
  }

  async function remove() {
    const debt = editing;
    if (changing || !debt) return;
    if (!confirm('Delete the debt "' + debt.description + '"?\n\nThis cannot be undone.')) return;

    const deleteButton = form.querySelector('[data-delete]');
    const idleText = deleteButton.textContent;
    changing = true;
    deleteButton.disabled = true;
    deleteButton.textContent = 'Deleting…';
    try {
      await ApiClient.deleteDebt(profileId, debt.id);
      forget(debt);
    } catch (error) {
      if (error.status === 401) return goToSignIn();
      // Deleted meanwhile (on another device, for example): gone all the same.
      if (error.status === 404) forget(debt);
      else showErrors(form, error);
    } finally {
      changing = false;
      deleteButton.disabled = false;
      deleteButton.textContent = idleText;
    }
  }

  function forget(debt) {
    data.debts = data.debts.filter((existing) => existing.id !== debt.id);
    closeForm();
    announce('Deleted: ' + debt.description + '.');
  }

  // ==================== Loading ====================

  async function loadRates() {
    ratesState = 'loading';
    render();
    rates = (await MaxMarket.load(localToday())) || rates;
    ratesState = rates ? 'ready' : 'failed';
    render();
  }

  async function start() {
    if (loading) return;
    if (!ApiClient.hasSession()) return goToSignIn();
    profileId = profileIdFromAddress() || MaxCurrentProfile.read();
    if (!profileId) return goHome();

    loading = true;
    if (!data) showView('loading');
    try {
      data = await ApiClient.loadProfileData(profileId, ['debts']);
      MaxCurrentProfile.save(profileId);

      if (editing) {
        const current = data.debts.find((debt) => debt.id === editing.id);
        if (current) editing = current;
        else {
          formOpen = false;
          editing = null;
        }
      }

      const saved = MaxMarket.savedRates();
      if (saved) rates = saved.rates;
      showRefreshError(null);
      render();
      showView('content');
      const needsRates = data.debts.some((debt) => debt.currency !== data.profile.mainCurrency);
      if (needsRates && !(saved && saved.isFresh)) await loadRates();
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

  document.querySelectorAll('[data-currencies]').forEach((select) => fillSelect(select, CURRENCIES.map((code) => [code, code])));
  document.getElementById('money-retry').addEventListener('click', start);
  MaxPullRefresh.enable({ refresh: start, isBusy: () => loading || changing });

  newButton.addEventListener('click', () => {
    if (!data) return;
    if (formOpen && !editing) closeForm();
    else openForm(null);
  });

  clearFieldErrorOnInput(form);
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    save();
  });
  form.querySelector('[data-cancel]').addEventListener('click', closeForm);
  form.querySelector('[data-delete]').addEventListener('click', remove);

  // Numbers written another way (js/preferences.js).
  MaxPreferences.onChange(() => {
    if (data) render();
  });

  start();
})();
