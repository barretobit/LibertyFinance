/* ===== Max dashboard (max/dashboard.html) =====
 *
 * One profile's wealth today and this month: net worth, liquid net worth, this month's
 * cash flow, the portfolios with their accounts, the split by account type and the
 * latest transactions. The numbers come from MaxValuation (js/valuation.js); the
 * exchange rates and metal prices from MaxMarket (js/market.js).
 *
 * The profile: ?profile=<id> in the address, else the current profile; opening it makes
 * it the current one. No session: the sign in page. Not one of the user's profiles: home.
 * The page shows the API data at once; when it needs rates and has no recent copy, it
 * shows the amounts 1:1 meanwhile and draws everything again once Randata answers.
 * Text that comes from the user or the server is written with textContent only.
 */

(() => {
  const SIGN_IN_PAGE = './';
  const HOME_PAGE = 'home.html';
  const COLLECTIONS = ['portfolios', 'accounts', 'transactions', 'assets', 'asset-history', 'incomes', 'expenses'];
  const DATA_KEYS = { 'asset-history': 'assetHistory' };
  const TRANSACTION_LABELS = { deposit: 'DEPOSIT', withdrawal: 'WITHDRAWAL', valuation: 'VALUATION', buy: 'BUY', sell: 'SELL' };

  const loadingView = document.getElementById('dashboard-loading');
  const errorView = document.getElementById('dashboard-error');
  const contentView = document.getElementById('dashboard-content');
  const refreshButton = document.getElementById('refresh-button');

  let data = null;
  let rates = null;
  // 'none' (not needed or not asked yet), 'loading', 'failed', 'ready'
  let ratesState = 'none';
  let loading = false;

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

  // ==================== Formatting ====================

  // The user's own calendar day, 'YYYY-MM-DD'.
  function localToday() {
    const now = new Date();
    return now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0') + '-' + String(now.getDate()).padStart(2, '0');
  }

  const moneyFormats = new Map();

  // "CHF 1,234.56", "€1,234.56", "¥1,235"; a code Intl does not know: "XYZ 1,234.56".
  function money(amount, currency) {
    if (!moneyFormats.has(currency)) {
      try {
        moneyFormats.set(currency, new Intl.NumberFormat('en-GB', { style: 'currency', currency, currencyDisplay: 'narrowSymbol' }));
      } catch (error) {
        const plain = new Intl.NumberFormat('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
        moneyFormats.set(currency, { format: (value) => currency + ' ' + plain.format(value) });
      }
    }
    // No "-0.00" for an amount that rounds to zero.
    return moneyFormats.get(currency).format(Math.abs(amount) < 0.005 ? 0 : amount);
  }

  function signedMoney(amount, currency) {
    return (amount > 0 ? '+' : '') + money(amount, currency);
  }

  function percent(value) {
    return (Math.round(value * 10) / 10).toLocaleString('en-GB') + '%';
  }

  function dayLabel(date, today) {
    const day = new Date(date + 'T00:00:00');
    const options = date.substring(0, 4) === today.substring(0, 4) ? { day: 'numeric', month: 'short' } : { day: 'numeric', month: 'short', year: 'numeric' };
    return day.toLocaleDateString('en-GB', options);
  }

  function monthLabel(month) {
    const [year, monthNumber] = month.split('-').map(Number);
    return new Date(year, monthNumber - 1, 1).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
  }

  function element(tagName, className, text) {
    const node = document.createElement(tagName);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function setText(id, text) {
    document.getElementById(id).textContent = text;
  }

  // A bar filled to `share` percent (0 to 100).
  function shareBar(share) {
    const bar = element('div', 'share-bar');
    const fill = element('span');
    fill.style.width = Math.min(100, Math.max(0, share)) + '%';
    bar.append(fill);
    return bar;
  }

  // ==================== Views ====================

  function showView(view) {
    loadingView.hidden = view !== 'loading';
    errorView.hidden = view !== 'error';
    contentView.hidden = view !== 'content';
  }

  function showLoadError(error) {
    setText('dashboard-error-message', error.message);
    showView('error');
  }

  // error: why a refresh failed, or null to hide the message.
  function showRefreshError(error) {
    const message = document.getElementById('refresh-error');
    message.textContent = error ? 'Could not refresh: ' + error.message : '';
    message.hidden = !error;
  }

  // ==================== Rendering ====================

  function render() {
    const today = localToday();
    const dashboard = MaxValuation.buildDashboard(data, rates, today);
    const currency = dashboard.mainCurrency;

    setText('profile-name', data.profile.name);
    document.title = data.profile.name + ' · Liberty Finance';

    // ----- Wealth -----
    setText('net-worth', money(dashboard.netWorth, currency));
    setText('liquid-net-worth', money(dashboard.liquidNetWorth, currency));
    renderRatesStatus(dashboard);

    // ----- This month -----
    const month = dashboard.thisMonth;
    setText('month-heading', monthLabel(month.month));
    setText('month-income', money(month.income, currency));
    setText('month-expenses', money(month.expenses, currency));
    setText('month-surplus', money(month.surplus, currency));
    setText('month-surplus-rate', month.surplusRate == null ? '' : '(' + percent(month.surplusRate) + ' of income)');
    setText('month-saved', money(month.saved, currency));
    setText('month-left', money(month.leftToSave, currency));
    const progress = document.getElementById('month-progress');
    progress.hidden = month.surplusSaved == null;
    if (month.surplusSaved != null) {
      document.getElementById('month-progress-bar').style.width = Math.min(100, Math.max(0, month.surplusSaved)) + '%';
      setText('month-progress-text', percent(Math.max(0, month.surplusSaved)) + ' of the surplus saved');
    }

    renderPortfolios(dashboard);
    renderAccountTypes(dashboard);
    renderTransactions(dashboard, today);
  }

  function renderRatesStatus(dashboard) {
    const status = document.getElementById('rates-status');
    let message = '';
    if (dashboard.needsRates) {
      if (ratesState === 'loading' && !rates) message = 'Loading exchange rates… Other currencies count 1:1 until then.';
      else if (!rates) message = 'Exchange rates could not be loaded: other currencies count 1:1.';
      else {
        message = 'Exchange rates and metal prices of ' + dayLabel(rates.asOf, localToday()) + '.';
        if (ratesState === 'loading') message += ' Updating…';
        if (dashboard.missingRates.length) message += ' No rate for ' + dashboard.missingRates.join(', ') + ': counted 1:1.';
        if (dashboard.missingMetalPrice) message += ' No metal price: metals use their last trade price.';
      }
    }
    status.textContent = message;
    status.hidden = !message;
    status.classList.toggle('dashboard-rates-warning', Boolean(dashboard.needsRates && (!rates || dashboard.missingRates.length || dashboard.missingMetalPrice)));
  }

  function renderPortfolios(dashboard) {
    const list = document.getElementById('portfolio-list');
    const currency = dashboard.mainCurrency;
    list.replaceChildren(
      ...dashboard.portfolios.map((portfolio) => {
        const card = element('article', 'portfolio');
        const head = element('div', 'portfolio-head');
        head.append(element('h3', 'portfolio-name', portfolio.name), element('span', 'portfolio-value', money(portfolio.value, currency)));
        const share = element('div', 'portfolio-share');
        share.append(shareBar(portfolio.share), element('span', 'portfolio-share-text', percent(portfolio.share)));

        const accounts = element('ul', 'account-list');
        accounts.setAttribute('aria-label', 'Accounts in ' + portfolio.name);
        portfolio.accounts.forEach((account) => {
          const row = element('li', 'account-row');
          const text = element('span', 'account-text');
          const details = account.type + ' · ' + account.currency + (account.inNetWorth ? '' : ' · not in net worth');
          text.append(element('span', 'account-name', account.name), element('span', 'account-meta', details));
          const amounts = element('span', 'account-amounts');
          amounts.append(element('span', 'account-value', money(account.value, account.currency)));
          if (account.currency !== currency) amounts.append(element('span', 'account-main', money(account.valueInMain, currency)));
          row.append(text, amounts);
          if (!account.inNetWorth) row.classList.add('account-excluded');
          accounts.append(row);
        });

        card.append(head, share, accounts);
        return card;
      }),
    );
    document.getElementById('accounts-empty').hidden = dashboard.portfolios.length > 0;
  }

  function renderAccountTypes(dashboard) {
    document.getElementById('types-section').hidden = dashboard.accountTypes.length === 0;
    document.getElementById('type-list').replaceChildren(
      ...dashboard.accountTypes.map((group) => {
        const item = element('li', 'share-item');
        const head = element('div', 'share-head');
        head.append(element('span', 'share-name', group.type), element('span', 'share-value', money(group.value, dashboard.mainCurrency)));
        const share = element('div', 'portfolio-share');
        share.append(shareBar(group.share), element('span', 'portfolio-share-text', percent(group.share)));
        item.append(head, share);
        return item;
      }),
    );
  }

  function renderTransactions(dashboard, today) {
    const transactions = dashboard.recentTransactions;
    document.getElementById('transactions-empty').hidden = transactions.length > 0;
    document.getElementById('transaction-list').replaceChildren(
      ...transactions.map((transaction) => {
        const row = element('li', 'transaction-row');
        const text = element('span', 'transaction-text');
        const label = TRANSACTION_LABELS[transaction.type] || transaction.type.toUpperCase();
        text.append(
          element('span', 'transaction-account', transaction.accountName),
          element('span', 'transaction-meta', dayLabel(transaction.date, today) + ' · ' + label + (transaction.symbol ? ' ' + transaction.symbol : '')),
        );
        // A valuation states a value, and a share trade moves money inside the account: no sign.
        // Deposits, withdrawals and metal trades move money in (+) or out (-).
        const isValuation = transaction.type === 'valuation';
        const isNeutral = isValuation || Boolean(transaction.symbol);
        const movesOut = transaction.type === 'withdrawal' || transaction.type === 'sell';
        const size = Math.abs(transaction.amount || 0);
        let amountText;
        if (isValuation) amountText = money(transaction.amount || 0, transaction.currency);
        else if (isNeutral) amountText = money(size, transaction.currency);
        else amountText = signedMoney(movesOut ? -size : size, transaction.currency);
        const amount = element('span', 'transaction-amount', amountText);
        if (!isNeutral) amount.classList.add(movesOut ? 'amount-out' : 'amount-in');
        row.append(text, amount);
        return row;
      }),
    );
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
    const profileId = profileIdFromAddress() || MaxCurrentProfile.read();
    if (!profileId) return goHome();

    loading = true;
    refreshButton.disabled = true;
    if (!data) showView('loading');
    try {
      const [profiles, ...lists] = await Promise.all([ApiClient.listProfiles(), ...COLLECTIONS.map((collection) => ApiClient.listProfileData(profileId, collection))]);
      const profile = profiles.find((item) => item.id === profileId);
      if (!profile) return goHome();
      MaxCurrentProfile.save(profileId);

      data = { profile };
      COLLECTIONS.forEach((collection, index) => {
        data[DATA_KEYS[collection] || collection] = lists[index] || [];
      });

      const saved = MaxMarket.savedRates();
      if (saved) rates = saved.rates;
      showRefreshError(null);
      render();
      showView('content');
      // Rates are asked only when something is in another currency or is metal.
      if (MaxValuation.buildDashboard(data, rates, localToday()).needsRates && !(saved && saved.isFresh)) await loadRates();
    } catch (error) {
      if (error.status === 401) return goToSignIn();
      // Not one of the user's profiles (deleted, or another user's).
      if (error.status === 404) {
        MaxCurrentProfile.save(null);
        return goHome();
      }
      // A refresh that failed keeps what is on screen and says why.
      if (data) showRefreshError(error);
      else showLoadError(error);
    } finally {
      loading = false;
      refreshButton.disabled = false;
    }
  }

  // ==================== Events ====================

  document.getElementById('dashboard-retry').addEventListener('click', start);

  // The installed app has no reload button: this one fetches the data again.
  refreshButton.addEventListener('click', start);

  start();
})();
