/* ===== Max goals (goals.html) =====
 *
 * The user's savings goals, funded from their accounts in priority order (as in Luc):
 *   - the totals card: what the targets come to, what the goals take from the accounts
 *     (FUNDED) and how many are reached, in the main currency.
 *   - the list: priority 1 first. Each goal with its share of the target, a bar, what its
 *     accounts give against the target (SHORT BY, EXCEEDS BY or TARGET REACHED), and each of
 *     its accounts with its share and what the goal takes from it. Tap one to change or
 *     delete it; + NEW adds one. The form opens above the list.
 *   - the form: name, target (main currency), priority (its place in the list; the other
 *     goals move to make room, and the priorities are saved as 1, 2, 3…) and the accounts
 *     that fund it, each with the share of its value the goal may take, the first drawn on first.
 * The numbers come from MaxValuation.buildGoals(); accounts in another currency and metals
 * use today's rates and prices (MaxMarket), 1:1 until they load.
 * Server calls go through ApiClient, form messages through MaxForms.
 *
 * No session: the sign in page. Refresh: pull the page down.
 * Text that comes from the user or the server is written with textContent only.
 */

(() => {
  const { translate } = MaxLanguage;
  const SIGN_IN_PAGE = 'sign-in.html';
  const COLLECTIONS = ['portfolios', 'accounts', 'transactions', 'assets', 'asset-history', 'loans', 'goals'];
  const ANNOUNCEMENT_SECONDS = 4;
  const AMOUNT_DECIMALS = 4;
  const SHARE_DECIMALS = 4;
  const DEFAULT_SHARE = 100;

  const { localToday, money, percent } = MaxFormat;
  const { clearErrors, showErrors, clearFieldErrorOnInput, setBusy, parseNumber, parsePercent, numberText } = MaxForms;

  const loadingView = document.getElementById('money-loading');
  const errorView = document.getElementById('money-error');
  const contentView = document.getElementById('money-content');
  const figures = document.getElementById('goal-figures');
  const ratesStatus = document.getElementById('rates-status');
  const listStatus = document.getElementById('list-status');
  const listError = document.getElementById('list-error');
  const newButton = document.getElementById('new-button');
  const list = document.getElementById('goal-list');
  const listEmpty = document.getElementById('list-empty');
  const form = document.getElementById('goal-form');
  const allocationList = document.getElementById('allocation-list');
  const allocationEmpty = document.getElementById('allocation-empty');
  const addAccountButton = document.getElementById('add-account');
  const targetHint = document.getElementById('goal-target-hint');

  // { user, portfolios, accounts, transactions, assets, assetHistory, loans, goals } as the API
  // answered; goals kept up to date after each change.
  let data = null;
  let rates = null;
  // 'none' (not needed or not asked yet), 'loading', 'failed', 'ready'
  let ratesState = 'none';
  let loading = false;
  let changing = false;
  let formOpen = false;
  // The goal being changed (as the API sent it), or null for a new one.
  let editing = null;
  let announcementTimer = null;

  // ==================== Navigation ====================

  function goToSignIn() {
    location.replace(SIGN_IN_PAGE);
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
    message.textContent = error ? translate('Could not refresh: {reason}', { reason: error.message }) : '';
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

  function result() {
    return MaxValuation.buildGoals(data, rates, localToday());
  }

  // The goals in priority order, as buildGoals() orders them (as the API sent them).
  function orderedGoals() {
    const byId = new Map(data.goals.map((goal) => [goal.id, goal]));
    return result().goals.map((goal) => byId.get(goal.id));
  }

  function render() {
    if (!data) return;
    const goalsResult = result();
    const mainCurrency = goalsResult.mainCurrency;
    MaxNavigation.showUser(data);
    document.title = translate('Goals') + ' · Liberty Finance';
    targetHint.textContent = translate('In {currency}, your main currency. Priority 1 is funded first.', { currency: mainCurrency });

    renderFigures(goalsResult);
    renderRatesStatus(goalsResult);
    newButton.setAttribute('aria-expanded', String(formOpen && !editing));
    list.replaceChildren(...goalsResult.goals.map((goal) => goalItem(goal, mainCurrency)));
    // While the form is open the note would sit under it, saying the same as the form.
    listEmpty.hidden = goalsResult.goals.length > 0 || formOpen;
    form.hidden = !formOpen;
  }

  function renderFigures(goalsResult) {
    const withoutCents = { cents: false };
    const fundedPercent = goalsResult.totalTarget > 0 ? (goalsResult.totalFunded / goalsResult.totalTarget) * 100 : null;
    const ring = document.getElementById('goals-ring');
    ring.hidden = fundedPercent === null;
    ring.style.setProperty('--ring-percent', (fundedPercent || 0) + '%');
    document.getElementById('goals-ring-percent').textContent = percent(fundedPercent || 0);
    const count = goalsResult.goals.length;
    const items = [
      [translate('Targets'), money(goalsResult.totalTarget, goalsResult.mainCurrency, withoutCents), translate('What the targets of all goals come to')],
      [translate('Funded'), money(goalsResult.totalFunded, goalsResult.mainCurrency, withoutCents), translate('What the goals take from their accounts, never more than their targets')],
      [translate('Reached'), translate('{amount} of {target}', { amount: goalsResult.reachedCount, target: count }), translate('Goals whose accounts give at least their target')],
    ];
    figures.replaceChildren(
      ...items.map(([label, value, hint], index) => {
        const figure = element('div', 'dashboard-figure');
        const term = element('dt', '', label);
        term.title = hint;
        const description = element('dd', '', value);
        if (index === 2 && count > 0 && goalsResult.reachedCount === count) description.classList.add('amount-in');
        figure.append(term, description);
        return figure;
      }),
    );
  }

  function renderRatesStatus(goalsResult) {
    let message = '';
    if (goalsResult.needsRates) {
      if (ratesState === 'loading' && !rates) message = translate('Loading exchange rates and metal prices… Other currencies count 1:1 until then.');
      else if (!rates) message = translate('Exchange rates could not be loaded: other currencies count 1:1.');
      else if (goalsResult.missingRates.length) message = translate('No rate for {currencies}: counted 1:1.', { currencies: goalsResult.missingRates.join(', ') });
      else if (goalsResult.missingMetalPrice) message = translate('No metal price today: metals are valued at their last trade.');
      else if (goalsResult.missingSharePrices.length) message = translate('No market price for {symbols}: the price of the last trade counts.', { symbols: goalsResult.missingSharePrices.join(', ') });
    }
    ratesStatus.textContent = message;
    ratesStatus.hidden = !message;
    ratesStatus.classList.toggle('dashboard-rates-warning', Boolean(message));
  }

  function statusOf(goal, mainCurrency) {
    if (goal.target <= 0) return { text: translate('No Target'), className: '' };
    if (goal.difference < 0) return { text: translate('Short by {amount}', { amount: money(-goal.difference, mainCurrency, { cents: false }) }), className: '' };
    if (goal.difference > 0) return { text: translate('Exceeds by {amount}', { amount: money(goal.difference, mainCurrency, { cents: false }) }), className: 'amount-in' };
    return { text: translate('Target Reached'), className: 'amount-in' };
  }

  // A goal: a button that opens it in the form. Only phrasing content inside (spans).
  function goalItem(goal, mainCurrency) {
    const withoutCents = { cents: false };
    const item = element('li');
    const button = element('button', 'goal-row');
    button.type = 'button';
    button.setAttribute('aria-controls', form.id);
    button.setAttribute('aria-expanded', String(formOpen && editing !== null && editing.id === goal.id));
    if (goal.reached) button.classList.add('is-reached');

    const head = element('span', 'goal-row-head');
    head.append(
      element('span', 'goal-place', '#' + goal.place),
      element('span', 'goal-name', goal.name),
      element('span', 'goal-percent' + (goal.reached ? ' amount-in' : ''), goal.reached ? translate('Reached') : percent(goal.percent)),
    );

    const bar = element('span', 'goal-bar');
    bar.setAttribute('aria-hidden', 'true');
    const fill = element('span', 'goal-bar-fill');
    fill.style.setProperty('--goal-percent', goal.percent.toFixed(2) + '%');
    bar.append(fill);

    const status = statusOf(goal, mainCurrency);
    const numbers = element('span', 'goal-row-figures');
    numbers.append(
      element('span', 'goal-row-amounts', translate('{amount} of {target}', { amount: money(goal.available, mainCurrency, withoutCents), target: money(goal.target, mainCurrency, withoutCents) })),
      element('span', 'goal-row-status ' + status.className, status.text),
    );

    const accounts = element('span', 'goal-accounts');
    if (goal.allocations.length === 0) accounts.append(element('span', 'goal-account goal-account-none', translate('No account assigned')));
    goal.allocations.forEach((allocation) => {
      const line = element('span', 'goal-account');
      line.append(
        element('span', 'goal-account-name', allocation.closed ? translate('{name} (closed)', { name: allocation.accountName }) : allocation.accountName),
        element('span', 'goal-account-share', percent(allocation.sharePercent)),
        element('span', 'goal-account-taken', money(allocation.taken, mainCurrency, withoutCents)),
      );
      line.title = translate('{name}: {value} left before this goal, {percent} of it is {available}, the goal takes {taken} and leaves {left}.', {
        name: allocation.accountName,
        value: money(allocation.accountValue, mainCurrency, withoutCents),
        percent: percent(allocation.sharePercent),
        available: money(allocation.available, mainCurrency, withoutCents),
        taken: money(allocation.taken, mainCurrency, withoutCents),
        left: money(allocation.left, mainCurrency, withoutCents),
      });
      accounts.append(line);
    });

    button.append(head, bar, numbers, accounts);
    button.addEventListener('click', () => openForm(data.goals.find((existing) => existing.id === goal.id) || null));
    item.append(button);
    return item;
  }

  // ==================== The form ====================

  function isActiveAccount(account) {
    return !account.disabledOn || account.disabledOn > localToday();
  }

  // The accounts a goal can be funded from: the active ones, by portfolio, plus a closed one
  // the goal already uses (so changing the goal does not drop it unasked).
  function accountOptions(selectedId) {
    const fragment = document.createDocumentFragment();
    const portfolioNames = new Map(data.portfolios.map((portfolio) => [portfolio.id, portfolio.name]));
    const offered = data.accounts.filter((account) => isActiveAccount(account) || account.id === selectedId);
    const byPortfolio = new Map();
    offered.forEach((account) => {
      if (!byPortfolio.has(account.portfolioId)) byPortfolio.set(account.portfolioId, []);
      byPortfolio.get(account.portfolioId).push(account);
    });
    [...byPortfolio.entries()]
      .sort(([first], [second]) => String(portfolioNames.get(first) || '').localeCompare(String(portfolioNames.get(second) || '')))
      .forEach(([portfolioId, accounts]) => {
        const group = document.createElement('optgroup');
        group.label = portfolioNames.get(portfolioId) || translate('Portfolio #{number}', { number: portfolioId });
        accounts
          .sort((first, second) => first.name.localeCompare(second.name))
          .forEach((account) => group.append(new Option(account.name + ' · ' + account.currency + (isActiveAccount(account) ? '' : ' (closed)'), String(account.id))));
        fragment.append(group);
      });
    return fragment;
  }

  function usedAccountIds() {
    return new Set([...allocationList.querySelectorAll('[data-allocation-account]')].map((select) => select.value));
  }

  // + ADD ACCOUNT only while an active account is not funding the goal yet.
  function renderAllocationEmpty() {
    allocationEmpty.hidden = allocationList.children.length > 0;
    const used = usedAccountIds();
    addAccountButton.hidden = !data.accounts.some((account) => isActiveAccount(account) && !used.has(String(account.id)));
  }

  function clearAllocationsError() {
    const slot = form.querySelector('[data-error-for="allocations"]');
    slot.textContent = '';
    slot.hidden = true;
  }

  function addAllocationRow(allocation) {
    const index = allocationList.children.length + 1;
    const row = element('li', 'goal-allocation');
    const accountId = 'goal-account-' + Date.now() + '-' + index;
    const shareId = accountId + '-share';

    const accountField = element('div', 'auth-field');
    const accountLabel = element('label', 'auth-label', translate('Account'));
    accountLabel.htmlFor = accountId;
    const select = element('select', 'auth-input auth-select');
    select.id = accountId;
    select.dataset.allocationAccount = '';
    select.append(accountOptions(allocation ? allocation.accountId : null));
    if (allocation) select.value = String(allocation.accountId);
    else {
      // A new row: the first account not funding this goal yet.
      const used = usedAccountIds();
      const free = [...select.options].find((option) => !used.has(option.value));
      if (free) select.value = free.value;
    }
    accountField.append(accountLabel, select);

    const shareField = element('div', 'auth-field');
    const shareLabel = element('label', 'auth-label', translate('Share %'));
    shareLabel.htmlFor = shareId;
    const share = element('input', 'auth-input');
    share.id = shareId;
    share.type = 'text';
    share.inputMode = 'decimal';
    share.autocomplete = 'off';
    share.dataset.allocationShare = '';
    share.dataset.number = 'percent';
    share.value = numberText(allocation ? allocation.sharePercent : DEFAULT_SHARE);
    shareField.append(shareLabel, share);

    const remove = element('button', 'goal-allocation-remove');
    remove.type = 'button';
    remove.setAttribute('aria-label', translate('Remove this account from the goal'));
    remove.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M6 6l12 12M18 6L6 18" /></svg>';
    remove.addEventListener('click', () => {
      row.remove();
      clearAllocationsError();
      renderAllocationEmpty();
      if (!addAccountButton.hidden) addAccountButton.focus();
    });

    row.append(accountField, shareField, remove);
    allocationList.append(row);
    renderAllocationEmpty();
    return select;
  }

  function fillPriorities(goalCount, place) {
    const select = form.elements.namedItem('priority');
    const options = [];
    for (let position = 1; position <= goalCount; position++) options.push(new Option(String(position), String(position)));
    select.replaceChildren(...options);
    select.value = String(place);
  }

  function openForm(goal) {
    formOpen = true;
    editing = goal || null;
    clearErrors(form);
    showListError('');
    form.querySelector('.profile-form-title').textContent = goal ? translate('Edit Goal') : translate('New Goal');
    form.querySelector('[type="submit"]').textContent = goal ? translate('Save') : translate('Add');
    form.querySelector('[data-delete]').hidden = !goal;
    const fields = form.elements;
    fields.namedItem('name').value = goal ? goal.name : '';
    fields.namedItem('target').value = goal ? numberText(goal.target) : '';

    const ordered = orderedGoals();
    if (goal) fillPriorities(ordered.length, ordered.findIndex((existing) => existing.id === goal.id) + 1);
    else fillPriorities(ordered.length + 1, ordered.length + 1);

    allocationList.replaceChildren();
    (goal ? goal.allocations || [] : []).forEach((allocation) => addAllocationRow(allocation));
    renderAllocationEmpty();

    render();
    form.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    if (!goal) fields.namedItem('name').focus({ preventScroll: true });
  }

  function closeForm() {
    formOpen = false;
    editing = null;
    render();
  }

  function goalFromForm() {
    const fields = form.elements;
    const fieldErrors = {};
    const name = fields.namedItem('name').value.trim();
    const target = parseNumber(fields.namedItem('target').value, AMOUNT_DECIMALS);
    if (!name) fieldErrors.name = translate('Enter a name for the goal.');
    if (!(target > 0)) fieldErrors.target = translate('Enter a target above 0, for example 25000.');

    const allocations = [];
    const seen = new Set();
    let allocationError = '';
    allocationList.querySelectorAll('.goal-allocation').forEach((row) => {
      const select = row.querySelector('[data-allocation-account]');
      const shareInput = row.querySelector('[data-allocation-share]');
      const accountId = Number(select.value);
      const sharePercent = parsePercent(shareInput.value, SHARE_DECIMALS);
      shareInput.removeAttribute('aria-invalid');
      select.removeAttribute('aria-invalid');
      if (!accountId) {
        allocationError = allocationError || translate('Pick an account in each row, or remove the row.');
        select.setAttribute('aria-invalid', 'true');
      } else if (seen.has(accountId)) {
        allocationError = allocationError || translate('Each account can fund the goal once: remove the repeated one.');
        select.setAttribute('aria-invalid', 'true');
      }
      if (!(sharePercent > 0) || sharePercent > 100) {
        allocationError = allocationError || translate('Enter each share as a percent above 0, at most 100.');
        shareInput.setAttribute('aria-invalid', 'true');
      }
      seen.add(accountId);
      allocations.push({ accountId, sharePercent });
    });
    if (allocationError) fieldErrors.allocations = allocationError;
    if (Object.keys(fieldErrors).length) return { fieldErrors };
    return { goal: { name, target, allocations }, place: Number(fields.namedItem('priority').value) || 1 };
  }

  function focusFirstError(fieldErrors) {
    const first = Object.keys(fieldErrors)[0];
    const input = first === 'allocations' ? allocationList.querySelector('[aria-invalid="true"]') : form.elements.namedItem(first);
    if (input) input.focus();
  }

  // Saves the goal at its place in the list, then the priorities of the goals that moved
  // (1, 2, 3… in list order). A goal saved by another device meanwhile keeps its place.
  async function save() {
    if (changing) return;
    clearErrors(form);
    const { goal, place, fieldErrors } = goalFromForm();
    if (fieldErrors) {
      showErrors(form, { message: translate('Please check the highlighted fields.'), fieldErrors });
      focusFirstError(fieldErrors);
      return;
    }

    const changed = editing;
    const others = orderedGoals().filter((existing) => !changed || existing.id !== changed.id);
    const position = Math.min(Math.max(place, 1), others.length + 1) - 1;
    changing = true;
    setBusy(form, true, translate('Saving…'));
    try {
      const details = { ...goal, priority: position + 1 };
      const saved = changed ? await ApiClient.updateGoal(changed.id, details) : await ApiClient.createGoal(details);
      keep(saved);
      const order = [...others];
      order.splice(position, 0, saved);
      await savePriorities(order);
      closeForm();
      announce(changed ? translate('Saved: {name}.', { name: goal.name }) : translate('Added: {name}.', { name: goal.name }));
    } catch (error) {
      if (error.status === 401) return goToSignIn();
      showErrors(form, error);
      // Part of the new order may be saved: show what the server has.
      if (error.status !== 400) start();
    } finally {
      changing = false;
      setBusy(form, false);
    }
  }

  // Saves 1, 2, 3… in this order for each goal whose priority is another number, so the
  // stored priorities match the places shown (Luc shows them too).
  async function savePriorities(order) {
    for (const [index, existing] of order.entries()) {
      if (existing.priority === index + 1) continue;
      keep(await ApiClient.updateGoal(existing.id, { ...existing, priority: index + 1 }));
    }
  }

  function keep(saved) {
    const index = data.goals.findIndex((existing) => existing.id === saved.id);
    if (index >= 0) data.goals[index] = saved;
    else data.goals.push(saved);
  }

  async function remove() {
    const goal = editing;
    if (changing || !goal) return;
    if (!confirm(translate('Delete the goal "{name}"? Its accounts stay as they are.', { name: goal.name }) + '\n\n' + translate('This cannot be undone.'))) return;

    const deleteButton = form.querySelector('[data-delete]');
    const idleText = deleteButton.textContent;
    changing = true;
    deleteButton.disabled = true;
    deleteButton.textContent = translate('Deleting…');
    try {
      await ApiClient.deleteGoal(goal.id);
      forget(goal);
      // The goals after it move up a place.
      await savePriorities(orderedGoals());
      render();
    } catch (error) {
      if (error.status === 401) return goToSignIn();
      // Deleted meanwhile (on another device, for example): gone all the same.
      if (error.status === 404 && data.goals.some((existing) => existing.id === goal.id)) forget(goal);
      else if (formOpen) showErrors(form, error);
      else {
        // Deleted, but a priority could not be saved: show what the server has.
        showListError(translate('Could not save the new order: {reason}', { reason: error.message }));
        start();
      }
    } finally {
      changing = false;
      deleteButton.disabled = false;
      deleteButton.textContent = idleText;
    }
  }

  function forget(goal) {
    data.goals = data.goals.filter((existing) => existing.id !== goal.id);
    closeForm();
    announce(translate('Deleted: {name}.', { name: goal.name }));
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

    loading = true;
    if (!data) showView('loading');
    try {
      data = await ApiClient.loadData(COLLECTIONS);

      // The goal being changed: its form stays open with what was typed, unless it was
      // deleted meanwhile (on another device, for example).
      if (editing) {
        const current = data.goals.find((goal) => goal.id === editing.id);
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
      if (result().needsRates && !(saved && saved.isFresh)) await loadRates();
    } catch (error) {
      if (error.status === 401) return goToSignIn();
      if (data) showRefreshError(error);
      else showLoadError(error);
    } finally {
      loading = false;
    }
  }

  // ==================== Events ====================

  document.getElementById('money-retry').addEventListener('click', start);
  MaxPullRefresh.enable({ refresh: start, isBusy: () => loading || changing });

  newButton.addEventListener('click', () => {
    if (!data) return;
    if (formOpen && !editing) closeForm();
    else openForm(null);
  });

  addAccountButton.addEventListener('click', () => {
    const select = addAllocationRow(null);
    select.focus();
  });

  clearFieldErrorOnInput(form);
  // The rows are added after clearFieldErrorOnInput: clear the accounts' message on any change in them.
  allocationList.addEventListener('input', clearAllocationsError);
  // Picking another account frees the one it had: + ADD ACCOUNT may show again.
  allocationList.addEventListener('change', renderAllocationEmpty);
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
