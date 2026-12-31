/* ===== Max portfolios (portfolios.html) =====
 *
 * The user's portfolios:
 *   - TOTAL: what the portfolios are worth together (net worth), its change since 1 January,
 *     and a bar with each portfolio's share of it.
 *   - PORTFOLIOS: one row each, the largest first, with its share, its value and what its
 *     investments gained since 1 January (money moved in or out is no gain). Tap one to open it.
 *     CLOSED ACCOUNTS below them, when there are any: each with what it was worth when it was
 *     closed; REOPEN brings it back with its history.
 *   - One portfolio, in this order: its accounts, the largest first, each with its custodian,
 *     its value (also in its own currency), its share of the portfolio, its gain over the
 *     period, the shares it holds (bought minus sold, at their average price; at today's price
 *     too when the account has automatic values) and, for metal, its grams; then its value, a chart of it over the period picked (YTD, 3M, 6M, 1Y, 3Y,
 *     5Y, or MAX from the first day of the accounts; point at it for the value of a day), the
 *     period's change and return (the gain of its accounts that track their performance), its
 *     share of the total; then its split by account type and by currency (a split that is all
 *     one type or all one currency is left out, and the ALLOCATION section when both are).
 * A phone shows the list or one portfolio (?portfolio=<id>, kept in the address; the back
 * arrow returns to the list), with its name and value at the top of the page. A computer
 * (900px and wider) shows both side by side, the first portfolio when none is picked. The title
 * of the accounts is the portfolio's name ("Savings Portfolio"), and each account has its own box.
 *
 * The numbers come from MaxValuation (js/valuation.js); the exchange rates and metal prices
 * from MaxMarket (js/market.js); money and dates are written by MaxFormat (js/format.js).
 *
 * Changing them, through ApiClient (form messages through MaxForms):
 *   - + ADD PORTFOLIO adds a portfolio (name, description), then opens it; the pencil on a
 *     portfolio renames it, or deletes it once it has no accounts. The one form moves to where it opens.
 *   - + ADD ACCOUNT adds an account to the portfolio shown; the pencil on an account changes
 *     it (also to another portfolio) or closes it (DisabledOn today: it leaves Max's figures and
 *     keeps its history). Only an account that never held anything can be deleted. An investment
 *     account is one of two kinds (ITS VALUE): updated by the user, or worth its stocks and funds at
 *     the market price, as metal is worth its grams: it then takes buys and sells only. The form shows the
 *     fields of the account's type: the metal for Precious Metal, what it held on the day Max
 *     starts following it (grams for metal, the own money in it for investments), nothing for
 *     Real Estate and Tangible Asset (valued from their assets). A custodian is picked from the
 *     user's, or a new one is typed and saved with the account. What a new account can leave as it
 *     is (the day it is tracked from, portfolio, custodian, what it counts in, notes) waits under
 *     MORE OPTIONS, which is open when an account is changed.
 *   - TRANSACTIONS on an account opens its transactions under it, the latest first, one account at
 *     a time. + ADD TRANSACTION beside it adds one; tap one to change or delete it. The form shows
 *     the fields of its type: an amount for a deposit, a withdrawal or a valuation; for a buy or a sell the grams
 *     (metal) or the symbol and shares, the price and the fee; an account worth its stocks and
 *     funds takes the total paid instead, and says what the fee was. The rules: MaxTransactions
 *     (js/transactions.js). Symbols are picked from Randata's market overview, the copy the
 *     Wall Street page keeps on this device (MaxWallStreetStore), or, for a sale in such an account,
 *     from what it holds (js/asset-picker.js). The market price of the day shows under the price.
 *   - ASSETS on a Real Estate or Tangible Asset account opens its assets the same way: add,
 *     change, sell and delete them, and record their value and mortgage by date (js/asset-panel.js).
 *
 * No session: the sign in page. Refresh: pull the page down (js/pull-refresh.js in the
 * installed app). Rates load as on the dashboard: the amounts show 1:1 until Randata
 * answers; the return of a period with metal waits for the rates of the day before it. Those of
 * every period load when the page opens, so another period shows its final return right away.
 * While they load the return is faded, without a text; a text says so only when they could not be
 * loaded.
 * Text that comes from the user or the server is written with textContent only.
 */

(() => {
  const { translate, translateCount, inSentence } = MaxLanguage;
  const SIGN_IN_PAGE = 'sign-in.html';
  const COLLECTIONS = ['portfolios', 'accounts', 'transactions', 'assets', 'asset-history', 'loans', 'custodians'];
  // The list's gain is always since 1 January; the portfolio's chart has its own period.
  const LIST_PERIOD = 'ytd';
  // Chart drawing area, in SVG units; CSS sets its width on screen (same proportions).
  const CHART_WIDTH = 320;
  const CHART_HEIGHT = 110;
  const CHART_PADDING = 6;
  const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';
  const DAY_MILLISECONDS = 86400000;
  // Each portfolio's color is the accent, paler for each smaller one (never fainter than this).
  const SMALLEST_OPACITY = 0.25;
  const OPACITY_STEP = 0.18;
  const WIDE_SCREEN = window.matchMedia('(min-width: 900px)');
  const CURRENCIES = ['CHF', 'EUR', 'USD', 'GBP', 'JPY'];
  const ANNOUNCEMENT_SECONDS = 4;
  // Amounts are stored with 4 decimals at most, grams with 6.
  const AMOUNT_DECIMALS = 4;
  const QUANTITY_DECIMALS = 6;
  // Valued from their assets: no opening value, nothing for performance.
  const ASSET_TYPES = ['Real Estate', 'Tangible Asset'];
  // The types whose opening value may be partly other people's money (an employer's, a gain).
  const COST_BASIS_TYPES = ['Investment Account', 'Retirement Fund'];
  // The custodian choice that types a new one.
  const NEW_CUSTODIAN = 'new';
  // An account's transactions show this many at first, and as many more at each SHOW MORE.
  const TRANSACTIONS_SHOWN = 10;
  // A price this many times the market's of that day, or as many times below it, is likely wrong.
  const UNLIKELY_PRICE_FACTOR = 1.5;
  const ASSET_KINDS = { stock: translate('Stock'), etf: translate('Fund') };
  // The names of what the API has in English.
  const ACCOUNT_TYPE_NAMES = {
    'Cash Account': translate('Cash Account'),
    'Investment Account': translate('Investment Account'),
    'Retirement Fund': translate('Retirement Fund'),
    'Precious Metal': translate('Precious Metal'),
    'Real Estate': translate('Real Estate'),
    'Tangible Asset': translate('Tangible Asset'),
  };
  // After an amount: "31.1 g gold".
  const METALS_IN_SENTENCE = { Gold: translate('gold'), Silver: translate('silver'), Platinum: translate('platinum'), Palladium: translate('palladium') };
  const PERIOD_NAMES = {
    ytd: translate('YTD'), '3m': translate('3M'), '6m': translate('6M'), '1y': translate('1Y'), '3y': translate('3Y'), '5y': translate('5Y'), max: translate('Max'),
  };

  const loadingView = document.getElementById('portfolios-loading');
  const errorView = document.getElementById('portfolios-error');
  const contentView = document.getElementById('portfolios-content');
  const detailView = document.getElementById('portfolio-detail');
  const backLink = document.getElementById('back-link');

  const { localToday, smallestShown, money, showLargeMoney, signedMoney, percent, signedPercent, dayLabel, rangeLabel } = MaxFormat;
  const withoutCents = { cents: false };

  let data = null;
  let rates = null;
  // 'none' (not needed or not asked yet), 'loading', 'failed', 'ready'
  let ratesState = 'none';
  let loading = false;
  let detailPeriod = MaxValuation.PERIODS[0];
  // The portfolio picked (?portfolio=<id>), or null for the list.
  let selectedId = portfolioIdFromAddress();
  // True once this page put a portfolio in the browser history: back then goes back to the list.
  let openedHere = false;
  // Rates of the day before a period, per day ('YYYY-MM-DD'); null when they could not be loaded.
  const pastRatesByDay = new Map();
  const pastRatesLoading = new Set();
  // The currencies and metals they were loaded for (MaxMarket.symbolsOf()).
  let pastRatesSymbols = '';
  // Portfolio histories per period, computed again only when the data, the rates or the day change.
  let historyCache = { data: null, rates: null, today: null, closesOn: null, byPeriod: new Map() };
  // The market price of a gram on the days asked by the forms, by metal, currency and day
  // (metalPriceFor()): null while it loads.
  const metalPrices = new Map();
  // What metals and shares cost on each day the charts draw.
  const priceHistory = MaxMarket.createPriceHistory(() => renderSoon());
  // Open at once when the settings page links to them.
  let showsClosedAccounts = location.hash === '#closed-accounts';
  // The portfolio shown in the detail (on a computer, the first when none is picked), or null.
  let shownPortfolioId = null;

  // Forms. True while a portfolio, account, custodian or transaction is saved or deleted: a pull to refresh
  // does nothing then.
  let changing = false;
  // The portfolio form: null (closed), 'new' or 'change' (the portfolio shown).
  let portfolioFormMode = null;
  // The account form: open or not, and the account it changes (as the API sent it; null: a new one).
  let accountFormOpen = false;
  let editingAccount = null;
  // The account whose transactions or assets are open, or null, and how many transactions show.
  let openAccountId = null;
  let transactionsShown = TRANSACTIONS_SHOWN;
  // The transaction form: open or not, and the transaction it changes (null: a new one).
  let transactionFormOpen = false;
  let editingTransaction = null;
  // Randata's stocks and ETFs by symbol, to pick from; null until loaded.
  let marketAssets = null;
  let marketAssetsLoading = false;
  // The market price of the share and day in the form: what was asked for, and the price in the
  // account's currency once it is there (null: none).
  let marketPriceAsked = '';
  let marketPriceFound = null;
  const announcementTimers = new Map();

  const portfolioForm = document.getElementById('portfolio-form');
  const accountForm = document.getElementById('account-form');
  const newPortfolioButton = document.getElementById('new-portfolio-button');
  const editPortfolioButton = document.getElementById('edit-portfolio-button');
  const newAccountButton = document.getElementById('new-account-button');
  const { clearErrors, showErrors, clearFieldErrorOnInput, setBusy, parseNumber, numberText } = MaxForms;

  // The transactions or assets of one account, in the list item of that account. The item stays the same
  // while the list is drawn again around it, so typing in the form is never interrupted.
  const transactionsPanel = document.getElementById('transactions-panel');
  const transactionsStatus = document.getElementById('transactions-status');
  const transactionForm = document.getElementById('transaction-form');
  const transactionList = document.getElementById('transaction-list');
  const transactionsEmpty = document.getElementById('transactions-empty');
  const moreTransactionsButton = document.getElementById('more-transactions');
  const transactionTotal = document.getElementById('transaction-total');
  const symbolHint = document.getElementById('transaction-symbol-hint');
  const priceHint = document.getElementById('transaction-price-hint');
  const symbolPicker = MaxAssetPicker.connect({
    input: transactionForm.elements.namedItem('symbol'),
    list: document.getElementById('transaction-symbols'),
    onPick: () => {
      clearErrors(transactionForm);
      updateTransactionHints();
      transactionForm.elements.namedItem('quantity').focus();
    },
  });
  const openItem = document.createElement('li');
  openItem.className = 'account-item';
  const assetPanel = MaxAssetPanel.create({
    data: () => data,
    isChanging: () => changing,
    setChanging: (flag) => {
      changing = flag;
    },
    apply: (changes) => {
      data = { ...data, ...changes };
      render();
    },
    render: () => render(),
    closeOtherForms: () => {
      accountFormOpen = false;
      editingAccount = null;
    },
    goToSignIn,
  });
  openItem.append(document.createElement('div'), transactionsPanel, assetPanel.panel);

  // ==================== Navigation ====================

  function goToSignIn() {
    location.replace(SIGN_IN_PAGE);
  }

  function portfolioIdFromAddress() {
    return Number(new URLSearchParams(location.search).get('portfolio')) || null;
  }

  // The address with this portfolio picked (or none).
  function addressFor(portfolioId) {
    const address = new URLSearchParams(location.search);
    if (portfolioId) address.set('portfolio', String(portfolioId));
    else address.delete('portfolio');
    const query = address.toString();
    return location.pathname + (query ? '?' + query : '');
  }

  // A phone opens the portfolio in place of the list, as a step back can undo; a computer
  // shows it beside the list, so the address changes without a new step.
  function openPortfolio(portfolioId) {
    if (portfolioId === selectedId && WIDE_SCREEN.matches) return;
    if (portfolioId !== shownPortfolioId) closeForms();
    selectedId = portfolioId;
    if (WIDE_SCREEN.matches) {
      history.replaceState(null, '', addressFor(portfolioId));
    } else {
      history.pushState(null, '', addressFor(portfolioId));
      openedHere = true;
      window.scrollTo(0, 0);
    }
    render();
  }

  function closePortfolio() {
    if (openedHere) {
      history.back();
      return;
    }
    selectedId = null;
    history.replaceState(null, '', addressFor(null));
    render();
  }

  // ==================== Helpers ====================

  function element(tagName, className, text) {
    const node = document.createElement(tagName);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function setText(id, text) {
    document.getElementById(id).textContent = text;
  }

  function svgElement(tagName, attributes = {}) {
    const node = document.createElementNS(SVG_NAMESPACE, tagName);
    Object.entries(attributes).forEach(([name, value]) => node.setAttribute(name, String(value)));
    return node;
  }

  // An amount or a percent in green when it rose, red when it fell, plain when it rounds to zero.
  function colorBySign(target, value, smallest) {
    target.classList.toggle('amount-in', value >= smallest);
    target.classList.toggle('amount-out', value <= -smallest);
  }

  // The accent's opacity for the portfolio at this place in the list (the largest first).
  function opacityAt(index) {
    return String(Math.max(SMALLEST_OPACITY, 1 - index * OPACITY_STEP));
  }

  // "12.5 shares", "1 share"; up to 4 decimals for fractions.
  function sharesText(shares) {
    const rounded = Number(shares.toFixed(4));
    return translateCount(rounded, '1 share', '{number} shares', { number: MaxFormat.number(rounded, { maximumFractionDigits: 4 }) });
  }

  // ==================== Views ====================

  function showView(view) {
    loadingView.hidden = view !== 'loading';
    errorView.hidden = view !== 'error';
    contentView.hidden = view !== 'content';
  }

  function showLoadError(error) {
    setText('portfolios-error-message', error.message);
    showView('error');
  }

  // error: why a refresh failed, or null to hide the message.
  function showRefreshError(error) {
    const message = document.getElementById('refresh-error');
    message.textContent = error ? translate('Could not refresh: {reason}', { reason: error.message }) : '';
    message.hidden = !error;
  }

  // ==================== Rendering ====================

  function historiesFor(period, today) {
    const closesOn = priceHistory.closesOn();
    if (historyCache.data !== data || historyCache.rates !== rates || historyCache.today !== today || historyCache.closesOn !== closesOn) {
      historyCache = { data, rates, today, closesOn, byPeriod: new Map() };
    }
    if (!historyCache.byPeriod.has(period)) historyCache.byPeriod.set(period, MaxValuation.buildPortfolioHistory(data, period, rates, today, closesOn));
    return historyCache.byPeriod.get(period);
  }

  // Figures that wait for the prices of past days: faded when that takes more than a moment.
  function showPricesLoading(target) {
    target.classList.toggle('rates-loading', priceHistory.isLoading());
    target.setAttribute('aria-busy', String(priceHistory.isLoading()));
  }

  function render() {
    const today = localToday();
    priceHistory.ask(data, today);
    const result = MaxValuation.buildPortfolios(data, rates, today);
    const currency = result.mainCurrency;

    // A portfolio no longer there (deleted, or its accounts closed): back to the list.
    const portfolioIds = result.portfolios.map((portfolio) => portfolio.id);
    if (selectedId && !portfolioIds.includes(selectedId)) {
      selectedId = null;
      history.replaceState(null, '', addressFor(null));
    }
    const shownId = selectedId || (WIDE_SCREEN.matches ? portfolioIds[0] : null) || null;
    // Another portfolio shown (the one changed was deleted, say): its forms close.
    if (shownId !== shownPortfolioId && (portfolioFormMode === 'change' || accountFormOpen)) {
      portfolioFormMode = null;
      accountFormOpen = false;
      editingAccount = null;
    }
    shownPortfolioId = shownId;
    const isDetailView = Boolean(selectedId) && !WIDE_SCREEN.matches;
    contentView.dataset.view = isDetailView ? 'detail' : 'list';
    backLink.classList.toggle('is-shown', isDetailView);

    const yearHistories = historiesFor(LIST_PERIOD, today);
    renderTotal(result, yearHistories);
    renderList(result, yearGains(today), shownId);
    renderClosedAccounts(today);
    renderRatesStatus(result);

    const portfolio = result.portfolios.find((item) => item.id === shownId);
    renderHeader(isDetailView ? portfolio : null, currency);
    // The account whose transactions or assets were open is not shown any more (another portfolio, or the
    // account was deleted, closed or moved).
    if (openAccountId && !(portfolio && portfolio.accounts.some((account) => account.id === openAccountId))) closeOpenAccount();
    detailView.hidden = !portfolio;
    if (portfolio) renderDetail(portfolio, currency, today);
    renderForms();
  }

  // The top of the page: PORTFOLIOS, or the portfolio a phone shows (null: none)
  // with its value, as its accounts come first and its own card far below them.
  function renderHeader(portfolio, currency) {
    MaxNavigation.showUser(data);
    setText('page-badge', portfolio ? translate('Portfolios') : 'Liberty Finance');
    setText('page-title', portfolio ? portfolio.name : translate('Portfolios'));
    const value = document.getElementById('page-value');
    value.textContent = portfolio ? money(portfolio.value, currency, withoutCents) : '';
    value.hidden = !portfolio;
    document.title = (portfolio ? portfolio.name : translate('Portfolios')) + ' · Liberty Finance';
  }

  // Speaks up only when the amounts are not right yet or cannot be (as on the dashboard).
  function renderRatesStatus(result) {
    const status = document.getElementById('rates-status');
    const messages = [];
    if (result.needsRates) {
      if (ratesState === 'loading' && !rates) messages.push(translate('Loading exchange rates… Other currencies count 1:1 until then.'));
      else if (!rates) messages.push(translate('Exchange rates could not be loaded: other currencies count 1:1.'));
      else {
        if (result.missingRates.length) messages.push(translate('No rate for {currencies}: counted 1:1.', { currencies: result.missingRates.join(', ') }));
        if (result.missingMetalPrice) messages.push(translate('No metal price: metals use their last trade price.'));
        if (result.missingSharePrices.length) messages.push(translate('No market price for {symbols}: the price of the last trade counts.', { symbols: result.missingSharePrices.join(', ') }));
      }
    }
    status.textContent = messages.join(' ');
    status.hidden = messages.length === 0;
    status.classList.toggle('dashboard-rates-warning', messages.length > 0 && ratesState !== 'loading');
  }

  // ----- All portfolios -----

  function renderTotal(result, histories) {
    const currency = result.mainCurrency;
    showLargeMoney(document.getElementById('portfolios-total'), result.total, currency);

    // The change since 1 January of all portfolios together.
    const changeLine = document.getElementById('portfolios-total-change');
    const all = result.portfolios.map((portfolio) => histories.get(portfolio.id)).filter(Boolean);
    // With what the user already had when an account was opened: that is no change.
    const base = all.reduce((sum, history) => sum + history.startValue + history.started, 0);
    const change = all.reduce((sum, history) => sum + history.change, 0);
    changeLine.hidden = all.length === 0;
    changeLine.textContent = signedMoney(change, currency, withoutCents) + (base > 0 ? ' (' + signedPercent((change / base) * 100) + ')' : '') + ' ' + PERIOD_NAMES[LIST_PERIOD];
    colorBySign(changeLine, change, smallestShown(false));
    showPricesLoading(changeLine);

    // Portfolios worth nothing (no accounts yet) take no room.
    const shareBar = document.getElementById('portfolios-share-bar');
    shareBar.replaceChildren(
      ...result.portfolios
        .map((portfolio, index) => {
          if (!(portfolio.share > 0)) return null;
          const segment = element('span', 'share-segment');
          segment.style.setProperty('--share', String(portfolio.share));
          segment.style.setProperty('--share-opacity', opacityAt(index));
          return segment;
        })
        .filter(Boolean),
    );
    shareBar.hidden = shareBar.children.length === 0;
  }

  // What each portfolio's investments gained since 1 January (see MaxValuation.portfolioGains()).
  function yearGains(today) {
    const startDay = MaxValuation.periodStartDay(LIST_PERIOD, today, data);
    const performance = MaxValuation.buildInvestmentPerformance(data, LIST_PERIOD, rates, pastRatesByDay.get(startDay) || null, today);
    // Those of the periods of a portfolio's chart too, before one is picked.
    if (performance.needsStartRates) {
      [...MaxValuation.PERIODS, ...MaxValuation.LONG_PERIODS].forEach((period) => loadPastRatesOf(MaxValuation.periodStartDay(period, today, data), today));
    }
    return MaxValuation.portfolioGains(data, performance);
  }

  function renderList(result, gainsByPortfolio, shownId) {
    const currency = result.mainCurrency;
    document.getElementById('portfolios-list').replaceChildren(
      ...result.portfolios.map((portfolio, index) => {
        const gains = gainsByPortfolio.get(portfolio.id);
        const item = element('li');
        const row = element('button', 'portfolios-row');
        row.type = 'button';
        if (portfolio.id === shownId && WIDE_SCREEN.matches) row.setAttribute('aria-current', 'true');
        row.style.setProperty('--share-opacity', opacityAt(index));

        const text = element('span', 'portfolios-row-text');
        const accountCount = portfolio.accounts.length;
        text.append(
          element('span', 'portfolios-row-name', portfolio.name),
          element('span', 'portfolios-row-meta', percent(portfolio.share) + ' · ' + translateCount(accountCount, '1 account', '{count} accounts')),
        );
        const figures = element('span', 'portfolios-row-figures');
        figures.append(element('span', 'portfolios-row-value', money(portfolio.value, currency, withoutCents)));
        // A dash when no account of it tracks its performance.
        const gain = element('span', 'portfolios-row-gain', gains ? signedMoney(gains.gain, currency, withoutCents) : '—');
        colorBySign(gain, gains ? gains.gain : 0, smallestShown(false));
        figures.append(gain);
        const arrow = svgElement('svg', { class: 'portfolios-row-arrow', viewBox: '0 0 24 24', 'aria-hidden': 'true', focusable: 'false' });
        arrow.append(svgElement('path', { d: 'M9 5l7 7-7 7' }));
        row.append(element('span', 'share-swatch'), text, figures, arrow);
        row.addEventListener('click', () => openPortfolio(portfolio.id));
        item.append(row);
        return item;
      }),
    );
    document.getElementById('portfolios-empty').hidden = result.portfolios.length > 0;
  }

  // ----- Closed accounts -----

  function renderClosedAccounts(today) {
    const accounts = MaxValuation.buildClosedAccounts(data, rates, today);
    document.getElementById('closed-accounts').hidden = accounts.length === 0;
    setText('closed-count', String(accounts.length));
    const toggle = document.getElementById('closed-toggle');
    toggle.setAttribute('aria-expanded', String(showsClosedAccounts));
    const list = document.getElementById('closed-list');
    list.hidden = !showsClosedAccounts;
    list.replaceChildren(
      ...accounts.map((account) => {
        const item = element('li', 'closed-account');
        const text = element('span', 'portfolios-row-text');
        text.append(
          element('span', 'portfolios-row-name', account.name),
          element('span', 'closed-account-meta', account.portfolioName + ' · ' + translate('closed {day}', { day: dayLabel(account.closedOn, today) }) + ' · ' + money(account.value, account.currency, withoutCents)),
        );
        const button = element('button', 'home-panel-action', translate('Reopen'));
        button.type = 'button';
        button.setAttribute('aria-label', translate('Reopen {name}', { name: account.name }));
        button.addEventListener('click', () => reopenAccount(account.id, button));
        item.append(text, button);
        return item;
      }),
    );
  }

  // Back in its portfolio, with everything it had.
  async function reopenAccount(accountId, button) {
    const account = rawAccount(accountId);
    if (changing || !account) return;
    changing = true;
    button.disabled = true;
    button.textContent = translate('Reopening…');
    try {
      const saved = await ApiClient.updateAccount(account.id, { ...account, disabledOn: null });
      data = { ...data, accounts: data.accounts.map((existing) => (existing.id === account.id ? saved : existing)) };
      render();
      announce('portfolios-status', translate('Reopened: {name}, in {portfolio}.', { name: saved.name, portfolio: rawPortfolio(saved.portfolioId).name }));
    } catch (error) {
      if (error.status === 401) return goToSignIn();
      announce('portfolios-status', translate('Not reopened: {reason}', { reason: error.message }));
      button.disabled = false;
      button.textContent = translate('Reopen');
    } finally {
      changing = false;
    }
  }

  // ----- One portfolio -----

  // "Savings Portfolio"; a name with the word in it already, in any of the languages, stays as it is.
  function portfolioTitle(name) {
    return /(^|\s)(portfolio|portefeuille|portafoglio|cartera|carteira|portefólio)(\s|$)/i.test(name) ? name : translate('{name} Portfolio', { name });
  }

  function renderDetail(portfolio, currency, today) {
    setText('detail-name', portfolio.name);
    setText('accounts-heading', portfolioTitle(portfolio.name));
    const description = document.getElementById('detail-description');
    description.textContent = portfolio.description;
    description.hidden = !portfolio.description;

    const valueLine = document.getElementById('detail-value');
    const readout = document.getElementById('detail-readout');
    showLargeMoney(valueLine, portfolio.value, currency);
    readout.textContent = translate('Today');

    document.querySelectorAll('[data-detail-period]').forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.detailPeriod === detailPeriod)));

    // The chart and the change over the period, without green or red: money put in and taken out
    // counts in both, so they are no gain or loss.
    const history = historiesFor(detailPeriod, today).get(portfolio.id);
    const chartHolder = document.getElementById('detail-chart');
    const changeValue = document.getElementById('detail-change');
    if (history) {
      setText('detail-dates', rangeLabel(history.points[0].date, today));
      changeValue.textContent = signedMoney(history.change, currency, withoutCents) + (history.percent != null ? ' (' + signedPercent(history.percent) + ')' : '');
      // While a day is pointed at: its value and date in place of today's.
      const showPoint = (index) => {
        const point = index == null ? null : history.points[index];
        showLargeMoney(valueLine, point ? point.value : portfolio.value, currency);
        readout.textContent = point ? dayLabel(point.date, today) : translate('Today');
      };
      chartHolder.replaceChildren(valueChart(portfolio, history, currency, today, showPoint));
    } else {
      setText('detail-dates', '');
      changeValue.textContent = '—';
      chartHolder.replaceChildren();
    }
    showPricesLoading(chartHolder);
    showPricesLoading(changeValue);

    // The return of the accounts that track their performance, over the same period.
    const startDay = MaxValuation.periodStartDay(detailPeriod, today, data);
    const performance = MaxValuation.buildInvestmentPerformance(data, detailPeriod, rates, pastRatesByDay.get(startDay) || null, today);
    const { accounts: tracked, gain, base } = MaxValuation.portfolioGains(data, performance).get(portfolio.id) || { accounts: [], gain: 0, base: 0 };
    const returnValue = document.getElementById('detail-return');
    returnValue.textContent = tracked.length ? signedMoney(gain, currency, withoutCents) + (base > 0 ? ' (' + signedPercent((gain / base) * 100) + ')' : '') : '—';
    colorBySign(returnValue, tracked.length ? gain : 0, smallestShown(false));
    const startRatesMissing = performance.startRatesMissing && tracked.some((account) => MaxValuation.isMarketAccount(rawAccount(account.id)));
    showStartRates(document.getElementById('detail-rates'), returnValue, startRatesMissing, startDay, today);

    setText('detail-share', percent(portfolio.share));
    setText('detail-account-count', String(portfolio.accounts.length));

    const showsTypes = isSplit(portfolio.byType);
    const showsCurrencies = isSplit(portfolio.byCurrency);
    document.getElementById('portfolio-allocation').hidden = !showsTypes && !showsCurrencies;
    document.getElementById('allocation-types-split').hidden = !showsTypes;
    document.getElementById('allocation-currencies-split').hidden = !showsCurrencies;
    renderAllocation('allocation-types', portfolio.byType, currency);
    renderAllocation('allocation-currencies', portfolio.byCurrency, currency);
    renderAccounts(portfolio, currency, new Map(tracked.map((account) => [account.id, account])));
    document.getElementById('accounts-empty').hidden = portfolio.accounts.length > 0;
  }

  // The return waits for the rates of the day before the period; today's stand in until then: it is
  // faded when that takes more than a moment (css: .rates-loading), and `status` says in orange
  // when they could not be loaded.
  function showStartRates(status, returnValue, startRatesMissing, startDay, today) {
    const isLoading = startRatesMissing && !pastRatesByDay.has(startDay);
    const hasFailed = startRatesMissing && !isLoading;
    returnValue.classList.toggle('rates-loading', isLoading);
    returnValue.setAttribute('aria-busy', String(isLoading));
    status.textContent = hasFailed ? translate('The rates of {day} could not be loaded: today’s stand in for the start value.', { day: dayLabel(startDay, today) }) : '';
    status.hidden = !hasFailed;
    status.classList.toggle('dashboard-rates-warning', hasFailed);
  }

  // A split says something only when the money is in more than one group: 100% in one
  // type or one currency is left out. A group worth nothing does not count.
  function isSplit(groups) {
    return groups.filter((group) => group.value !== 0).length > 1;
  }

  // One line per group: its name and share, its value, and a bar as long as its share.
  function renderAllocation(listId, groups, currency) {
    document.getElementById(listId).replaceChildren(
      ...groups.map((group) => {
        const item = element('li', 'allocation-row');
        const bar = element('span', 'allocation-bar');
        bar.style.setProperty('--share', String(group.share));
        item.append(
          element('span', 'allocation-name', ACCOUNT_TYPE_NAMES[group.name] || group.name),
          element('span', 'allocation-share', percent(group.share)),
          element('span', 'allocation-value', money(group.value, currency, withoutCents)),
          bar,
        );
        return item;
      }),
    );
  }

  // Each account, in its own box: its name and value in the main currency; under them its type,
  // custodian and currency, its value in its own currency when that is another, its gain over the period,
  // what it holds, and a bar as long as its share of the portfolio.
  function renderAccounts(portfolio, currency, gainsById) {
    const list = document.getElementById('account-list');
    const items = portfolio.accounts.map((account) => {
      const summary = accountSummary(account, currency, gainsById);
      if (account.id === openAccountId) {
        openItem.firstElementChild.replaceWith(summary);
        return openItem;
      }
      const item = element('li', 'account-item');
      item.append(summary);
      return item;
    });
    // Drawn around the item of the open account, which never leaves the page.
    [...list.children].filter((child) => !items.includes(child)).forEach((child) => child.remove());
    items.forEach((item, index) => {
      if (list.children[index] !== item) list.insertBefore(item, list.children[index] || null);
    });
    if (!openAccountId) return;
    const account = rawAccount(openAccountId);
    const hasAssets = ASSET_TYPES.includes(account.type);
    transactionsPanel.hidden = hasAssets;
    assetPanel.panel.hidden = !hasAssets;
    if (hasAssets) assetPanel.draw(account);
    else renderTransactions(account);
  }

  function accountSummary(account, currency, gainsById) {
    const item = element('div', 'account-summary');
    const head = element('div', 'account-head');
    const editButton = element('button', 'profile-edit account-edit');
    editButton.type = 'button';
    editButton.setAttribute('aria-label', translate('Edit {name}', { name: account.name }));
    editButton.setAttribute('aria-controls', accountForm.id);
    editButton.setAttribute('aria-expanded', String(accountFormOpen && editingAccount !== null && editingAccount.id === account.id));
    editButton.append(pencilIcon());
    editButton.addEventListener('click', () => openAccountForm(rawAccount(account.id)));
    head.append(element('h3', 'account-name', account.name), element('span', 'account-value', money(account.valueInMain, currency, withoutCents)), editButton);

    const meta = [ACCOUNT_TYPE_NAMES[account.type] || account.type, account.custodianName, account.currency].filter(Boolean).join(' · ');
    const details = element('div', 'account-details');
    details.append(element('span', 'account-meta', meta));
    if (account.currency !== currency) details.append(element('span', 'account-own-value', money(account.value, account.currency, withoutCents)));

    const notes = element('div', 'account-notes');
    if (account.shareOfPortfolio != null) notes.append(element('span', 'account-share', translate('{percent} of portfolio', { percent: percent(account.shareOfPortfolio) })));
    const gain = gainsById.get(account.id);
    if (gain) {
      const gainText = element(
        'span',
        'account-gain',
        signedMoney(gain.gain, gain.currency, withoutCents) + (gain.percent != null ? ' (' + signedPercent(gain.percent) + ')' : '') + ' ' + PERIOD_NAMES[detailPeriod],
      );
      colorBySign(gainText, gain.gain, smallestShown(false));
      notes.append(gainText);
    }
    const flags = [];
    if (!account.inNetWorth) flags.push(translate('Not in Net Worth'));
    else if (!account.inLiquidNetWorth) flags.push(translate('Not Liquid'));
    if (account.valueOnly) flags.push(translate('Value Only'));
    if (account.automaticValues) flags.push(translate('Automatic Value'));
    flags.forEach((flag) => notes.append(element('span', 'account-flag', flag)));
    if (account.fees > 0) notes.append(element('span', 'account-fees', translate('Fees paid {amount}', { amount: money(account.fees, account.currency) })));

    // The band on top of the account's box: where the account starts.
    const top = element('div', 'account-top');
    top.append(head, details);
    item.append(top);
    if (notes.children.length) item.append(notes);

    if (account.shareOfPortfolio != null) {
      const bar = element('span', 'allocation-bar account-bar');
      bar.style.setProperty('--share', String(account.shareOfPortfolio));
      item.append(bar);
    }

    if (account.grams != null) {
      const grams = element('p', 'account-holding-line', MaxFormat.number(account.grams, { maximumFractionDigits: 2 }) + ' g' + (account.metalType ? ' ' + (METALS_IN_SENTENCE[account.metalType] || account.metalType) : ''));
      if (account.metalCost != null) grams.append(' · ' + (account.metalCost < smallestShown(false) ? translate('Gift') : translate('Cost {amount}', { amount: money(account.metalCost, account.currency, withoutCents) })));
      item.append(grams);
    }
    if (account.holdings.length) item.append(holdingsList(account));
    const actions = element('div', 'account-actions');
    actions.append(contentToggle(account), addButton(account));
    item.append(actions);
    return item;
  }

  // TRANSACTIONS or ASSETS, and how many: opens them under the account, or closes them.
  function contentToggle(account) {
    const hasAssets = ASSET_TYPES.includes(account.type);
    const name = hasAssets ? translate('Assets') : translate('Transactions');
    const count = (hasAssets ? data.assets : data.transactions).filter((item) => item.accountId === account.id).length;
    const isOpen = account.id === openAccountId;
    const button = element('button', 'account-transactions-toggle');
    button.type = 'button';
    button.dataset.contentOf = String(account.id);
    button.setAttribute('aria-expanded', String(isOpen));
    button.setAttribute('aria-label', hasAssets ? translate('Assets of {account}, {count}', { account: account.name, count }) : translate('Transactions of {account}, {count}', { account: account.name, count }));
    const arrow = svgElement('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true', focusable: 'false' });
    arrow.append(svgElement('path', { d: 'M9 6l6 6-6 6' }));
    button.append(arrow, element('span', '', name), element('span', 'account-transactions-count', MaxFormat.number(count)));
    button.addEventListener('click', () => {
      if (changing) return;
      closeOpenAccount();
      if (!isOpen) openAccountId = account.id;
      render();
      // The button was drawn again: the keyboard stays on it.
      const drawnAgain = document.querySelector('[data-content-of="' + account.id + '"]');
      if (drawnAgain) drawnAgain.focus({ preventScroll: true });
    });
    return button;
  }

  // + ADD TRANSACTION or + ADD ASSET: straight to the form of a new one in the account, or closes it.
  function addButton(account) {
    const hasAssets = ASSET_TYPES.includes(account.type);
    const isOpen = account.id === openAccountId && (hasAssets ? assetPanel.isAdding() : transactionFormOpen && !editingTransaction);
    const button = element('button', 'home-panel-action account-add', '+ ' + (hasAssets ? translate('Add Asset') : translate('Add Transaction')));
    button.type = 'button';
    button.setAttribute('aria-label', hasAssets ? translate('Add asset to {account}', { account: account.name }) : translate('Add transaction to {account}', { account: account.name }));
    button.setAttribute('aria-controls', hasAssets ? 'asset-form' : transactionForm.id);
    button.setAttribute('aria-expanded', String(isOpen));
    button.addEventListener('click', () => {
      if (changing) return;
      if (isOpen) return hasAssets ? assetPanel.cancel() : closeTransactionForm();
      if (account.id !== openAccountId) closeOpenAccount();
      openAccountId = account.id;
      // The form finds its fields only once its account's transactions or assets are on the page.
      render();
      if (hasAssets) assetPanel.openNewForm();
      else openTransactionForm(null);
    });
    return button;
  }

  // The shares an account holds: symbol, how many, and what they cost (average price), or, in an
  // account with automatic values, what they are worth and gained since they were bought.
  function holdingsList(account) {
    const list = element('ul', 'holding-list');
    list.setAttribute('aria-label', translate('Shares held in {account}', { account: account.name }));
    account.holdings.forEach((holding) => {
      const row = element('li', 'holding-row');
      const text = element('span', 'holding-text');
      text.append(element('span', 'holding-symbol', holding.symbol), element('span', 'holding-shares', sharesText(holding.shares) + ' · ' + translate('avg {price}', { price: money(holding.averagePrice, account.currency) })));
      const figure = element('span', 'holding-cost');
      if (holding.value == null) {
        figure.append(element('span', 'holding-cost-label', translate('Cost')), element('span', 'holding-cost-value', money(holding.cost, account.currency, withoutCents)));
      } else {
        const gainPercent = holding.cost > 0 ? ' (' + signedPercent((holding.gain / holding.cost) * 100) + ')' : '';
        const gain = element('span', 'holding-cost-label', signedMoney(holding.gain, account.currency, withoutCents) + gainPercent);
        colorBySign(gain, holding.gain, smallestShown(false));
        figure.append(element('span', 'holding-cost-value', money(holding.value, account.currency, withoutCents)), gain);
      }
      row.append(text, figure);
      list.append(row);
    });
    return list;
  }

  // ----- The value chart -----

  function dayNumber(date) {
    return Date.parse(date + 'T00:00:00Z') / DAY_MILLISECONDS;
  }

  // Where each point sits: time across, the lowest value at the bottom and the highest at the
  // top; a line that moves by less than half a unit is drawn flat, across the middle.
  function chartPositions(points) {
    const firstDay = dayNumber(points[0].date);
    const daySpan = Math.max(1, dayNumber(points[points.length - 1].date) - firstDay);
    const values = points.map((point) => point.value);
    const lowest = Math.min(...values);
    const range = Math.max(...values) - lowest;
    const innerWidth = CHART_WIDTH - 2 * CHART_PADDING;
    const innerHeight = CHART_HEIGHT - 2 * CHART_PADDING;
    return points.map((point) => ({
      x: CHART_PADDING + ((dayNumber(point.date) - firstDay) / daySpan) * innerWidth,
      y: range >= 0.5 ? CHART_PADDING + (1 - (point.value - lowest) / range) * innerHeight : CHART_HEIGHT / 2,
    }));
  }

  // The portfolio's value over the period: a line over a faint area, a dotted line at the
  // start value and a dot on today, as the dashboard's small charts. While the pointer or a
  // finger moves over it (or the arrow keys, once it has focus), a hairline and the dot mark
  // the day under it and showPoint(index) shows its value; showPoint(null) shows today's.
  function valueChart(portfolio, history, currency, today, showPoint) {
    const points = history.points;
    const positions = chartPositions(points);
    const first = positions[0];
    const last = positions[positions.length - 1];
    const line = positions.map((position, index) => (index ? 'L' : 'M') + position.x.toFixed(2) + ' ' + position.y.toFixed(2)).join(' ');

    const chart = element('div', 'portfolio-chart detail-chart');
    chart.tabIndex = 0;
    chart.setAttribute('role', 'img');
    chart.setAttribute(
      'aria-label',
      translate('{name}: {start} on {day}, {end} today', { name: portfolio.name, start: money(history.startValue, currency, withoutCents), day: dayLabel(points[0].date, today), end: money(history.endValue, currency, withoutCents) }),
    );

    const svg = svgElement('svg', { class: 'sparkline', viewBox: '0 0 ' + CHART_WIDTH + ' ' + CHART_HEIGHT, 'aria-hidden': 'true', focusable: 'false' });
    const hairline = svgElement('line', { class: 'sparkline-hairline', y1: 0, y2: CHART_HEIGHT, visibility: 'hidden' });
    const dot = svgElement('circle', { class: 'sparkline-dot', cx: last.x, cy: last.y, r: 3.5 });
    svg.append(
      svgElement('path', { class: 'sparkline-area', d: line + ' L' + last.x.toFixed(2) + ' ' + CHART_HEIGHT + ' L' + first.x.toFixed(2) + ' ' + CHART_HEIGHT + ' Z' }),
      svgElement('line', { class: 'sparkline-start', x1: first.x, x2: CHART_WIDTH - CHART_PADDING, y1: first.y, y2: first.y }),
      svgElement('path', { class: 'sparkline-line', d: line }),
      hairline,
      dot,
    );
    chart.append(svg);

    let shownIndex = null;
    function mark(index) {
      shownIndex = index;
      const position = positions[index == null ? positions.length - 1 : index];
      hairline.setAttribute('x1', position.x);
      hairline.setAttribute('x2', position.x);
      hairline.setAttribute('visibility', index == null ? 'hidden' : 'visible');
      dot.setAttribute('cx', position.x);
      dot.setAttribute('cy', position.y);
      showPoint(index);
    }

    function indexAt(clientX) {
      const box = svg.getBoundingClientRect();
      const x = ((clientX - box.left) / box.width) * CHART_WIDTH;
      let nearest = 0;
      positions.forEach((position, index) => {
        if (Math.abs(position.x - x) < Math.abs(positions[nearest].x - x)) nearest = index;
      });
      return nearest;
    }

    chart.addEventListener('pointerdown', (event) => mark(indexAt(event.clientX)));
    chart.addEventListener('pointermove', (event) => mark(indexAt(event.clientX)));
    chart.addEventListener('pointerleave', () => mark(null));
    chart.addEventListener('pointercancel', () => mark(null));
    // A finger lifted: back to today. A mouse keeps showing the day under it.
    chart.addEventListener('pointerup', (event) => {
      if (event.pointerType !== 'mouse') mark(null);
    });
    chart.addEventListener('keydown', (event) => {
      const lastIndex = positions.length - 1;
      const current = shownIndex == null ? lastIndex : shownIndex;
      const moves = { ArrowLeft: current - 1, ArrowRight: current + 1, Home: 0, End: lastIndex };
      if (!(event.key in moves)) return;
      event.preventDefault();
      mark(Math.min(lastIndex, Math.max(0, moves[event.key])));
    });
    chart.addEventListener('blur', () => mark(null));
    return chart;
  }

  // ==================== Forms ====================

  function pencilIcon() {
    const icon = svgElement('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true', focusable: 'false' });
    icon.append(svgElement('path', { d: 'M4 20h4L19 9l-4-4L4 16v4zM13 7l4 4' }));
    return icon;
  }

  // The account as the API sent it.
  function rawAccount(accountId) {
    return data.accounts.find((account) => account.id === accountId) || null;
  }

  function rawPortfolio(portfolioId) {
    return data.portfolios.find((portfolio) => portfolio.id === portfolioId) || null;
  }

  // A short message under a card's heading ('portfolios-status' or 'accounts-status'), gone after a few seconds.
  function announce(statusId, message) {
    const status = document.getElementById(statusId);
    clearTimeout(announcementTimers.get(statusId));
    status.textContent = message;
    announcementTimers.set(
      statusId,
      setTimeout(() => {
        status.textContent = '';
      }, ANNOUNCEMENT_SECONDS * 1000),
    );
  }

  function fillSelect(select, options) {
    select.replaceChildren(...options.map(([value, text]) => new Option(text, value)));
  }

  // A currency outside the list (stored by Luc, for example) is offered too, so it stays.
  function setCurrency(select, currency) {
    if (![...select.options].some((option) => option.value === currency)) select.add(new Option(currency, currency));
    select.value = currency;
  }

  // A field with a message is never left hidden under MORE OPTIONS.
  function openOptionsWithErrors(form) {
    form.querySelectorAll('details').forEach((options) => {
      if (options.querySelector('[aria-invalid="true"]')) options.open = true;
    });
  }

  // Shows the field messages and puts the cursor in the first field that has one.
  function refuse(form, fieldErrors) {
    showErrors(form, { message: translate('Please check the highlighted fields.'), fieldErrors });
    openOptionsWithErrors(form);
    form.elements.namedItem(Object.keys(fieldErrors)[0]).focus();
  }

  function closeForms() {
    portfolioFormMode = null;
    accountFormOpen = false;
    editingAccount = null;
    transactionFormOpen = false;
    editingTransaction = null;
    assetPanel.closeForms();
  }

  // Shows the forms as the state says, and the buttons that open them as pressed.
  function renderForms() {
    portfolioForm.hidden = !portfolioFormMode;
    accountForm.hidden = !accountFormOpen;
    newPortfolioButton.setAttribute('aria-expanded', String(portfolioFormMode === 'new'));
    editPortfolioButton.setAttribute('aria-expanded', String(portfolioFormMode === 'change'));
    newAccountButton.setAttribute('aria-expanded', String(accountFormOpen && !editingAccount));
    transactionForm.hidden = !transactionFormOpen;
  }

  // ----- Portfolio: name and description -----

  // mode: 'new' (in the PORTFOLIOS card) or 'change' (the portfolio shown, in its card).
  function openPortfolioForm(mode) {
    const portfolio = mode === 'change' ? rawPortfolio(shownPortfolioId) : null;
    if (mode === 'change' && !portfolio) return;
    portfolioFormMode = mode;
    document.getElementById(mode === 'new' ? 'portfolio-form-new-slot' : 'portfolio-form-edit-slot').append(portfolioForm);
    clearErrors(portfolioForm);
    portfolioForm.querySelector('.profile-form-title').textContent = mode === 'new' ? translate('New Portfolio') : translate('Edit Portfolio');
    portfolioForm.querySelector('[type="submit"]').textContent = mode === 'new' ? translate('Add') : translate('Save');
    const hasAccounts = Boolean(portfolio) && data.accounts.some((account) => account.portfolioId === portfolio.id);
    portfolioForm.querySelector('[data-delete]').hidden = mode === 'new' || hasAccounts;
    document.getElementById('portfolio-delete-hint').hidden = !hasAccounts;
    portfolioForm.elements.namedItem('name').value = portfolio ? portfolio.name : '';
    portfolioForm.elements.namedItem('description').value = portfolio ? portfolio.description || '' : '';
    renderForms();
    portfolioForm.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    if (mode === 'new') portfolioForm.elements.namedItem('name').focus({ preventScroll: true });
  }

  function closePortfolioForm() {
    portfolioFormMode = null;
    renderForms();
  }

  async function savePortfolio() {
    if (changing) return;
    clearErrors(portfolioForm);
    const name = portfolioForm.elements.namedItem('name').value.trim();
    const description = portfolioForm.elements.namedItem('description').value.trim();
    if (!name) return refuse(portfolioForm, { name: translate('Enter a name for the portfolio.') });

    const changed = portfolioFormMode === 'change' ? rawPortfolio(shownPortfolioId) : null;
    changing = true;
    setBusy(portfolioForm, true, translate('Saving…'));
    try {
      const saved = changed ? await ApiClient.updatePortfolio(changed.id, { name, description }) : await ApiClient.createPortfolio({ name, description });
      if (changed) data.portfolios[data.portfolios.indexOf(changed)] = saved;
      else data.portfolios.push(saved);
      data = { ...data };
      portfolioFormMode = null;
      if (changed) render();
      // A new one opens, ready for its first account.
      else openPortfolio(saved.id);
      announce('accounts-status', changed ? translate('Saved: {name}.', { name: saved.name }) : translate('Added: {name}.', { name: saved.name }));
    } catch (error) {
      if (error.status === 401) return goToSignIn();
      showErrors(portfolioForm, error);
    } finally {
      changing = false;
      setBusy(portfolioForm, false);
    }
  }

  async function deletePortfolio() {
    const portfolio = rawPortfolio(shownPortfolioId);
    if (changing || !portfolio) return;
    if (!confirm(translate('Delete the portfolio "{name}"? It has no accounts.', { name: portfolio.name }) + '\n\n' + translate('This cannot be undone.'))) return;

    const deleteButton = portfolioForm.querySelector('[data-delete]');
    changing = true;
    deleteButton.disabled = true;
    deleteButton.textContent = translate('Deleting…');
    try {
      await ApiClient.deletePortfolio(portfolio.id);
      forgetPortfolio(portfolio);
    } catch (error) {
      if (error.status === 401) return goToSignIn();
      // Deleted meanwhile (on another device, for example): gone all the same.
      if (error.status === 404) forgetPortfolio(portfolio);
      else showErrors(portfolioForm, error);
    } finally {
      changing = false;
      deleteButton.disabled = false;
      deleteButton.textContent = translate('Delete Portfolio');
    }
  }

  // Drops a portfolio (it has no accounts) from what the page holds, then shows the list.
  function forgetPortfolio(portfolio) {
    data = { ...data, portfolios: data.portfolios.filter((item) => item.id !== portfolio.id) };
    closeForms();
    if (selectedId === portfolio.id && !WIDE_SCREEN.matches) closePortfolio();
    else {
      selectedId = null;
      history.replaceState(null, '', addressFor(null));
      render();
    }
    announce('portfolios-status', translate('Deleted: {name}.', { name: portfolio.name }));
  }

  // ----- The price of metal that was a gift, or whose price is not remembered -----

  // The market price of a gram on a day: { price, isThatDay }. isThatDay is false for a day before
  // the prices of Randata start: today's stands in. null when Randata cannot be reached.
  async function loadMetalPrice(metalType, currency, date) {
    const today = localToday();
    const account = { currency, metalType };
    if (date < today) {
      const closesOn = await MaxMarket.loadPriceHistory({ accounts: [account] }, today);
      if (!closesOn) return null;
      if (Object.keys(closesOn(date)).length > 0) {
        const dayRates = await MaxMarket.loadOn(date, today, MaxMarket.symbolsOf({ user: data.user, accounts: [account] }));
        const price = dayRates && dayRates.metalPerGram(metalType, currency);
        return price ? { price, isThatDay: true } : null;
      }
    }
    const saved = MaxMarket.savedRates();
    const todayRates = saved && saved.isFresh ? saved.rates : await MaxMarket.load(today);
    const price = todayRates && todayRates.metalPerGram(metalType, currency);
    return price ? { price, isThatDay: date === today } : null;
  }

  // The same, asked once: null while it loads (onLoaded() runs then), and undefined when it failed.
  function metalPriceFor(metalType, currency, date, onLoaded) {
    const key = [metalType, currency, date].join(' ');
    if (!metalPrices.has(key)) {
      metalPrices.set(key, null);
      loadMetalPrice(metalType, currency, date).then((found) => {
        metalPrices.set(key, found || undefined);
        onLoaded();
      });
    }
    return metalPrices.get(key);
  }

  // The next form opened asks again for the prices that could not be loaded.
  function forgetFailedPrices() {
    metalPrices.forEach((found, key) => {
      if (found === undefined) metalPrices.delete(key);
    });
  }

  // "It was worth CHF 1,234 that day (CHF 123.40 a gram)."
  function metalWorthText(grams, found, currency) {
    const day = found.isThatDay ? '' : ' ' + translate('There is no market price that far back, so today’s counts.');
    return translate('{amount} ({price} a gram).', { amount: money(grams * found.price, currency), price: money(found.price, currency) }) + day;
  }

  // ----- Account -----

  // Worth its shares at the market price, as the form says.
  function isAutomaticInForm() {
    return accountForm.elements.namedItem('type').value === 'Investment Account' && accountForm.elements.namedItem('valuedby').value === 'market';
  }

  // Such an account starts with its first buy. What one updated by hand held when Max began to
  // follow it stays, as part of its history.
  function hasOpeningFields() {
    if (ASSET_TYPES.includes(accountForm.elements.namedItem('type').value)) return false;
    return !isAutomaticInForm() || Boolean(editingAccount && editingAccount.openingValue > 0);
  }

  // What the kind picked means, and for an account that changes its kind, what it will be worth.
  function automaticHint() {
    const isAutomatic = isAutomaticInForm();
    const what = isAutomatic
      ? translate('You enter what you buy and sell, also what you bought years ago. Liberty Finance works out its value every day from the market prices, so it cannot be typed in. Cash in the account does not count. You don’t know what is in it? Pick “I update it myself”.')
      : translate('You enter the money you put in and take out, and from time to time what it is worth. The rest is its gain or loss.');
    if (!editingAccount || editingAccount.type !== 'Investment Account' || isAutomatic === Boolean(editingAccount.automaticValues)) return what;
    const { id, currency } = editingAccount;
    const ownTransactions = data.transactions.filter((transaction) => transaction.accountId === id);
    if (MaxValuation.holdingsOf(ownTransactions, localToday()).length === 0) return isAutomatic ? what + ' ' + translate('This account has no shares yet: its value stays as it is until you add a buy.') : what;
    const switched = { ...data, accounts: data.accounts.map((account) => (account.id === id ? { ...account, automaticValues: isAutomatic } : account)) };
    const valueIn = (someData) => MaxValuation.buildDashboard(someData, rates, localToday()).portfolios.flatMap((portfolio) => portfolio.accounts).find((account) => account.id === id).value;
    const values = { from: money(valueIn(data), currency, withoutCents), to: money(valueIn(switched), currency, withoutCents) };
    const change = isAutomatic ? translate('Its value goes from {from} to {to}. The values entered so far stay in its history.', values) : translate('Its value goes from {from} to {to}: add a valuation to set it.', values);
    return what + ' ' + change;
  }

  // Shows the fields that fit the type picked; on a new account the switches take the type's
  // defaults (a home is not liquid; a home or a car is no investment).
  function updateAccountFields(setDefaults) {
    const fields = accountForm.elements;
    const type = fields.namedItem('type').value;
    const isAsset = ASSET_TYPES.includes(type);
    const isMetal = type === 'Precious Metal';
    document.getElementById('account-metal-field').hidden = !isMetal;
    document.getElementById('account-automatic-field').hidden = type !== 'Investment Account';
    setText('account-automatic-hint', automaticHint());
    document.getElementById('account-opening-fields').hidden = !hasOpeningFields();
    // It counts from its first buy, whenever that was.
    document.getElementById('account-opening-date-field').hidden = isAutomaticInForm() && !hasOpeningFields();
    document.getElementById('account-assets-hint').hidden = !isAsset;
    updateOpeningFields();
    document.getElementById('account-track-toggle').hidden = isAsset;
    document.getElementById('account-value-only-toggle').hidden = isAsset;
    document.getElementById('account-value-only-hint').hidden = isAsset;
    if (setDefaults) {
      fields.namedItem('inliquidnetworth').checked = type !== 'Real Estate';
      fields.namedItem('trackperformance').checked = !isAsset && type !== 'Cash Account';
    }
    updateAccountSwitches();
  }

  // What the account already holds: named for the day picked. For metal its grams, and once there
  // are some, how the user got them and what they are worth.
  function updateOpeningFields() {
    const fields = accountForm.elements;
    const type = fields.namedItem('type').value;
    const isMetal = type === 'Precious Metal';
    const date = fields.namedItem('openingdate').value;
    // null: today.
    const day = !date || date === localToday() ? null : dayLabel(date, localToday());
    const grams = isMetal ? parseNumber(fields.namedItem('openingquantity').value, QUANTITY_DECIMALS) : null;
    const isBought = fields.namedItem('origin').value === 'bought';
    document.getElementById('account-opening-value-field').hidden = isMetal;
    const isCash = type === 'Cash Account';
    if (day) setText('account-opening-value-label', isCash ? translate('Balance on {day}', { day }) : translate('Worth on {day}', { day }));
    else setText('account-opening-value-label', isCash ? translate('Balance today') : translate('Worth today'));
    document.getElementById('account-opening-quantity-field').hidden = !isMetal;
    setText('account-opening-quantity-label', day ? translate('Grams you had on {day}', { day }) : translate('Grams you have'));
    document.getElementById('account-origin-field').hidden = !(grams > 0);
    document.getElementById('account-cost-basis-field').hidden = isMetal ? !(grams > 0 && isBought) : !COST_BASIS_TYPES.includes(type);
    setText('account-cost-basis-label', isMetal ? translate('What it cost') : translate('Own money in it'));
    document.getElementById('account-cost-basis-hint').hidden = isMetal;

    const worth = document.getElementById('account-metal-worth');
    worth.hidden = !(grams > 0 && date && date <= localToday());
    if (worth.hidden) return;
    const metalType = fields.namedItem('metaltype').value;
    const currency = fields.namedItem('currency').value;
    if (keepsOpeningWorth({ openingQuantity: grams, openingDate: date, metalType, currency })) {
      worth.textContent = translate('Starts at {amount}: gains count from there.', { amount: money(editingAccount.openingValue, currency) });
      return;
    }
    const found = metalPriceFor(metalType, currency, date, () => {
      if (accountFormOpen) updateOpeningFields();
    });
    if (found) worth.textContent = translate('Starts at its market value: {worth} Gains count from there.', { worth: metalWorthText(grams, found, currency) });
    else worth.textContent = found === null ? translate('Loading its market price…') : translate('The market price could not be loaded.');
  }

  // Whether metal in the account being changed keeps what it was worth at the start: what that
  // comes from is as it was.
  function keepsOpeningWorth(account) {
    return Boolean(editingAccount) && editingAccount.openingValue > 0 && ['openingQuantity', 'openingDate', 'metalType', 'currency'].every((key) => account[key] === editingAccount[key]);
  }

  // Liquid net worth is part of net worth; a value-only account is never in performance.
  function updateAccountSwitches() {
    const fields = accountForm.elements;
    const inNetWorth = fields.namedItem('innetworth').checked;
    fields.namedItem('inliquidnetworth').disabled = !inNetWorth;
    if (!inNetWorth) fields.namedItem('inliquidnetworth').checked = false;
    fields.namedItem('trackperformance').disabled = fields.namedItem('valueonly').checked;
  }

  function updateCustodianField() {
    const isNew = accountForm.elements.namedItem('custodian').value === NEW_CUSTODIAN;
    document.getElementById('account-custodian-name-field').hidden = !isNew;
    if (isNew) accountForm.elements.namedItem('custodianname').focus();
  }

  // account: the one to change (as the API sent it), or null for a new one in the portfolio shown.
  function openAccountForm(account) {
    if (!shownPortfolioId) return;
    transactionFormOpen = false;
    editingTransaction = null;
    assetPanel.closeForms();
    accountFormOpen = true;
    editingAccount = account || null;
    clearErrors(accountForm);
    const fields = accountForm.elements;
    accountForm.querySelector('.profile-form-title').textContent = account ? translate('Edit Account') : translate('New Account');
    accountForm.querySelector('[type="submit"]').textContent = account ? translate('Save') : translate('Add');
    accountForm.querySelector('[data-change-only]').hidden = !account;
    document.getElementById('account-more').open = Boolean(account);
    accountForm.querySelector('[data-delete]').hidden = !account || hasHistory(account);

    fields.namedItem('name').value = account ? account.name : '';
    fields.namedItem('type').value = account ? account.type : 'Cash Account';
    fields.namedItem('metaltype').value = account && account.metalType ? account.metalType : 'Gold';
    // A new one is worth its stocks and funds, unless the user picks otherwise.
    fields.namedItem('valuedby').value = !account || account.automaticValues ? 'market' : 'user';
    forgetFailedPrices();
    setCurrency(fields.namedItem('currency'), account ? account.currency : data.user.mainCurrency);

    const portfolios = [...data.portfolios].sort((first, second) => first.name.localeCompare(second.name));
    fillSelect(fields.namedItem('portfolio'), portfolios.map((portfolio) => [String(portfolio.id), portfolio.name]));
    fields.namedItem('portfolio').value = String(account ? account.portfolioId : shownPortfolioId);

    const custodians = [...data.custodians].sort((first, second) => first.name.localeCompare(second.name));
    fillSelect(fields.namedItem('custodian'), [['', translate('— None —')], ...custodians.map((custodian) => [String(custodian.id), custodian.name]), [NEW_CUSTODIAN, '+ ' + translate('New custodian…')]]);
    fields.namedItem('custodian').value = account && account.custodianId ? String(account.custodianId) : '';
    fields.namedItem('custodianname').value = '';
    document.getElementById('account-custodian-name-field').hidden = true;

    fields.namedItem('openingdate').value = account ? account.openingDate : localToday();
    fields.namedItem('openingvalue').value = account ? numberText(account.openingValue) : '';
    fields.namedItem('openingquantity').value = account ? numberText(account.openingQuantity) : '';
    fields.namedItem('openingcostbasis').value = account ? numberText(account.openingCostBasis) : '';
    // Metal: a cost of 0 is a gift; none, not known.
    fields.namedItem('origin').value = !account || !(account.openingQuantity > 0) || account.openingCostBasis > 0 ? 'bought' : account.openingCostBasis === 0 ? 'gift' : 'unknown';
    fields.namedItem('innetworth').checked = account ? account.includeInNetWorth !== false : true;
    fields.namedItem('inliquidnetworth').checked = account ? account.includeInLiquidNetWorth !== false : true;
    fields.namedItem('trackperformance').checked = account ? account.trackPerformance !== false : true;
    fields.namedItem('valueonly').checked = account ? Boolean(account.valueOnly) : false;
    fields.namedItem('notes').value = account ? account.notes || '' : '';
    updateAccountFields(!account);

    render();
    accountForm.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    // A new one: straight to typing. A change: no keyboard popping up over the form.
    if (!account) fields.namedItem('name').focus({ preventScroll: true });
  }

  function closeAccountForm() {
    accountFormOpen = false;
    editingAccount = null;
    render();
  }

  // The account the form describes, the fields it does not show kept as they were; or
  // { fieldErrors } when something is missing or wrong. Metal it starts with has no openingValue
  // yet (null) unless keepsOpeningWorth(): saveAccount() sets it from the market.
  function accountFromForm() {
    const fields = accountForm.elements;
    const fieldErrors = {};
    const type = fields.namedItem('type').value;
    const isAsset = ASSET_TYPES.includes(type);
    const isMetal = type === 'Precious Metal';
    const name = fields.namedItem('name').value.trim();
    const custodianChoice = fields.namedItem('custodian').value;
    const custodianName = fields.namedItem('custodianname').value.trim();
    const openingDate = fields.namedItem('openingdate').value;
    const hasOpening = hasOpeningFields();
    const openingValue = hasOpening && !isMetal ? parseNumber(fields.namedItem('openingvalue').value, AMOUNT_DECIMALS) : 0;
    const openingQuantity = isMetal ? parseNumber(fields.namedItem('openingquantity').value, QUANTITY_DECIMALS) : null;
    const origin = openingQuantity > 0 ? fields.namedItem('origin').value : null;
    let openingCostBasis = null;
    if (origin === 'gift') openingCostBasis = 0;
    else if (origin === 'bought' || (hasOpening && COST_BASIS_TYPES.includes(type))) openingCostBasis = parseNumber(fields.namedItem('openingcostbasis').value, AMOUNT_DECIMALS);

    if (!name) fieldErrors.name = translate('Enter a name for the account.');
    if (custodianChoice === NEW_CUSTODIAN && !custodianName) fieldErrors.custodianname = translate('Enter the custodian’s name, or pick None.');
    if (!openingDate) fieldErrors.openingdate = translate('Pick the day Liberty Finance starts following the account.');
    else if (openingQuantity > 0 && openingDate > localToday()) fieldErrors.openingdate = translate('Pick today or an earlier day.');
    if (Number.isNaN(openingValue)) fieldErrors.openingvalue = translate('Enter an amount from 0 up, for example 1250.50, or leave it empty.');
    if (Number.isNaN(openingQuantity)) fieldErrors.openingquantity = translate('Enter the grams from 0 up, for example 31.1, or leave it empty.');
    if (origin === 'bought') {
      if (!(openingCostBasis > 0)) fieldErrors.openingcostbasis = translate('Enter what it cost, or pick “It was a gift” or “I don’t remember the price” above.');
    } else if (Number.isNaN(openingCostBasis)) fieldErrors.openingcostbasis = translate('Enter an amount from 0 up, or leave it empty.');
    else if (openingCostBasis != null && openingCostBasis > (openingValue || 0)) fieldErrors.openingcostbasis = translate('Your own money cannot be more than the value then.');
    if (Object.keys(fieldErrors).length) return { fieldErrors };

    const valueOnly = !isAsset && fields.namedItem('valueonly').checked;
    const account = {
      ...(editingAccount || {}),
      portfolioId: Number(fields.namedItem('portfolio').value),
      custodianId: custodianChoice && custodianChoice !== NEW_CUSTODIAN ? Number(custodianChoice) : null,
      name,
      type,
      currency: fields.namedItem('currency').value,
      metalType: isMetal ? fields.namedItem('metaltype').value : null,
      automaticValues: isMetal || isAutomaticInForm(),
      openingDate,
      openingValue: openingValue || 0,
      openingQuantity: isMetal ? openingQuantity || 0 : null,
      openingCostBasis,
      trackPerformance: !isAsset && !valueOnly && fields.namedItem('trackperformance').checked,
      valueOnly,
      includeInNetWorth: fields.namedItem('innetworth').checked,
      includeInLiquidNetWorth: fields.namedItem('innetworth').checked && fields.namedItem('inliquidnetworth').checked,
      notes: fields.namedItem('notes').value.trim(),
    };
    if (origin) account.openingValue = keepsOpeningWorth(account) ? editingAccount.openingValue : null;
    return { account, newCustodianName: custodianChoice === NEW_CUSTODIAN ? custodianName : null };
  }

  async function saveAccount() {
    if (changing) return;
    clearErrors(accountForm);
    const { account, newCustodianName, fieldErrors } = accountFromForm();
    if (fieldErrors) return refuse(accountForm, fieldErrors);

    const changed = editingAccount;
    changing = true;
    setBusy(accountForm, true, translate('Saving…'));
    try {
      if (account.openingValue === null) {
        const found = await loadMetalPrice(account.metalType, account.currency, account.openingDate);
        if (!found) throw new Error(translate('The market price of the metal could not be loaded. Try again in a moment.'));
        account.openingValue = Math.round(account.openingQuantity * found.price * 100) / 100;
      }
      // A new custodian first: the account points to it. Kept even if the account then fails,
      // so a second try picks it from the list.
      if (newCustodianName) {
        const custodian = await ApiClient.createCustodian({ name: newCustodianName });
        data.custodians.push(custodian);
        account.custodianId = custodian.id;
        accountForm.elements.namedItem('custodian').add(new Option(custodian.name, String(custodian.id)), 1);
        accountForm.elements.namedItem('custodian').value = String(custodian.id);
        document.getElementById('account-custodian-name-field').hidden = true;
      }
      const saved = changed ? await ApiClient.updateAccount(changed.id, account) : await ApiClient.createAccount(account);
      const index = changed ? data.accounts.findIndex((existing) => existing.id === changed.id) : -1;
      const accounts = [...data.accounts];
      if (index >= 0) accounts[index] = saved;
      else accounts.push(saved);
      data = { ...data, accounts };
      accountFormOpen = false;
      editingAccount = null;
      render();
      loadNeededRates();
      const movedTo = saved.portfolioId !== shownPortfolioId ? rawPortfolio(saved.portfolioId) : null;
      if (movedTo) announce('accounts-status', translate('Moved {name} to {portfolio}.', { name: saved.name, portfolio: movedTo.name }));
      else announce('accounts-status', changed ? translate('Saved: {name}.', { name: saved.name }) : translate('Added: {name}.', { name: saved.name }));
    } catch (error) {
      if (error.status === 401) return goToSignIn();
      showErrors(accountForm, error);
      openOptionsWithErrors(accountForm);
    } finally {
      changing = false;
      setBusy(accountForm, false);
    }
  }

  // Closing keeps the account and its history, out of Max's figures from today on.
  async function closeAccount() {
    const account = editingAccount;
    if (changing || !account) return;
    const { value } = MaxValuation.buildPortfolios(data, rates, localToday()).portfolios.flatMap((portfolio) => portfolio.accounts).find((item) => item.id === account.id);
    const stillWorth = Math.abs(value) < smallestShown(true) ? '' : '\n\n' + translate('It is still worth {amount}, which leaves your totals. If you moved that money, enter it first.', { amount: money(value, account.currency) });
    if (!confirm(translate('Close the account "{name}"?', { name: account.name }) + '\n\n' + translate('It leaves your figures from today on and keeps its history. You can reopen it under Closed Accounts.') + stillWorth)) return;
    await changeAccountWith(accountForm.querySelector('[data-close]'), translate('Closing…'), async () => {
      const saved = await ApiClient.updateAccount(account.id, { ...account, disabledOn: localToday() });
      data = { ...data, accounts: data.accounts.map((existing) => (existing.id === account.id ? saved : existing)) };
      return translate('Closed: {name}. It is under Closed Accounts, below the list of portfolios.', { name: account.name });
    });
  }

  // Whether it ever held anything: it can then be closed, not deleted (the API refuses it too).
  function hasHistory(account) {
    const isOfAccount = (item) => item.accountId === account.id;
    return account.openingValue > 0 || account.openingQuantity > 0 || data.transactions.some(isOfAccount) || data.assets.some(isOfAccount);
  }

  // Only one added by mistake (see hasHistory()).
  async function deleteAccount() {
    const account = editingAccount;
    if (changing || !account) return;
    if (!confirm(translate('Delete the account "{name}"? It never held anything.', { name: account.name }) + '\n\n' + translate('This cannot be undone.'))) return;
    await changeAccountWith(accountForm.querySelector('[data-delete]'), translate('Deleting…'), async () => {
      try {
        await ApiClient.deleteAccount(account.id);
      } catch (error) {
        // Deleted meanwhile (on another device, for example): gone all the same.
        if (error.status !== 404) throw error;
      }
      data = { ...data, accounts: data.accounts.filter((existing) => existing.id !== account.id) };
      return translate('Deleted: {name}.', { name: account.name });
    });
  }

  // Runs change() with `button` busy; on success closes the form and says what changed().
  async function changeAccountWith(button, busyText, change) {
    const idleText = button.textContent;
    changing = true;
    button.disabled = true;
    button.textContent = busyText;
    try {
      const message = await change();
      accountFormOpen = false;
      editingAccount = null;
      render();
      announce('accounts-status', message);
    } catch (error) {
      if (error.status === 401) return goToSignIn();
      showErrors(accountForm, error);
    } finally {
      changing = false;
      button.disabled = false;
      button.textContent = idleText;
    }
  }

  // ----- Transactions of an account -----

  function closeOpenAccount() {
    openAccountId = null;
    transactionsShown = TRANSACTIONS_SHOWN;
    transactionFormOpen = false;
    editingTransaction = null;
    transactionsStatus.textContent = '';
    assetPanel.close();
  }

  function renderTransactions(account) {
    const today = localToday();
    const transactions = MaxTransactions.latestFirst(data.transactions, account.id);
    transactionList.setAttribute('aria-label', translate('Transactions of {name}', { name: account.name }));
    transactionList.replaceChildren(...transactions.slice(0, transactionsShown).map((transaction) => transactionRow(account, transaction, today)));
    const hiddenCount = Math.max(0, transactions.length - transactionsShown);
    moreTransactionsButton.hidden = hiddenCount === 0;
    moreTransactionsButton.textContent = translate('Show More ({count})', { count: MaxFormat.number(hiddenCount) });
    transactionsEmpty.hidden = transactions.length > 0 || transactionFormOpen;
  }

  // "12 × $250.00", with the fee when there was one; "" when it is no trade.
  function tradeText(account, transaction) {
    if (!MaxTransactions.isTrade(transaction.type) || transaction.quantity == null) return '';
    const quantity = MaxFormat.number(Number(transaction.quantity), { maximumFractionDigits: 6 });
    const parts = [quantity + (MaxTransactions.isMetalAccount(account) ? ' g' : '') + ' × ' + money(transaction.unitPrice || 0, account.currency)];
    if (transaction.fee) parts.push(translate('Fee {amount}', { amount: money(transaction.fee, account.currency) }));
    return parts.join(' · ');
  }

  // A transaction: a button that opens it in the form.
  function transactionRow(account, transaction, today) {
    const item = element('li');
    const row = element('button', 'money-row');
    row.type = 'button';
    row.setAttribute('aria-controls', transactionForm.id);
    row.setAttribute('aria-expanded', String(transactionFormOpen && editingTransaction !== null && editingTransaction.id === transaction.id));
    const text = element('span', 'money-row-text');
    const name = MaxTransactions.typeName(transaction) + (transaction.symbol ? ' ' + transaction.symbol : '');
    const meta = [dayLabel(transaction.date, today), tradeText(account, transaction), transaction.notes].filter(Boolean).join(' · ');
    text.append(element('span', 'money-row-name', name), element('span', 'money-row-meta', meta));
    const { amount, direction } = MaxTransactions.movement(account, transaction);
    const amountText = element('span', 'money-row-amount', direction === 0 ? money(amount, account.currency) : signedMoney(amount, account.currency));
    amountText.classList.toggle('amount-in', direction > 0);
    amountText.classList.toggle('amount-out', direction < 0);
    row.append(text, amountText);
    row.addEventListener('click', () => {
      if (!changing) openTransactionForm(transaction);
    });
    item.append(row);
    return item;
  }

  // transaction: the one to change (as the API sent it), or null for a new one.
  function openTransactionForm(transaction) {
    const account = rawAccount(openAccountId);
    if (!account) return;
    accountFormOpen = false;
    editingAccount = null;
    transactionFormOpen = true;
    editingTransaction = transaction || null;
    clearErrors(transactionForm);
    const fields = transactionForm.elements;
    transactionForm.querySelector('.profile-form-title').textContent = transaction ? translate('Edit Transaction') : translate('New Transaction');
    transactionForm.querySelector('[type="submit"]').textContent = transaction ? translate('Save') : translate('Add');
    transactionForm.querySelector('[data-delete]').hidden = !transaction;

    const types = MaxTransactions.typesFor(account, data.transactions, transaction);
    forgetFailedPrices();
    fillSelect(fields.namedItem('type'), types.map((type) => [type, MaxTransactions.TYPE_NAMES[type]]));
    fields.namedItem('type').value = transaction ? transaction.type : types[0];
    fields.namedItem('date').max = localToday();
    fields.namedItem('date').value = transaction ? transaction.date : localToday();
    const isTrade = Boolean(transaction) && MaxTransactions.isTrade(transaction.type);
    // The sign follows the type; a valuation keeps its own (an overdrawn account).
    fields.namedItem('amount').value = transaction && !isTrade ? numberText(transaction.type === 'valuation' ? transaction.amount : Math.abs(transaction.amount)) : '';
    fields.namedItem('origin').value = transaction && MaxValuation.isGift(transaction) ? 'gift' : 'bought';
    fields.namedItem('symbol').value = isTrade ? transaction.symbol || '' : '';
    fields.namedItem('quantity').value = isTrade ? numberText(transaction.quantity) : '';
    fields.namedItem('unitprice').value = isTrade ? numberText(transaction.unitPrice) : '';
    fields.namedItem('fee').value = isTrade ? numberText(transaction.fee) : '';
    fields.namedItem('total').value = isTrade ? numberText(Math.abs(transaction.amount)) : '';
    fields.namedItem('notes').value = transaction ? transaction.notes || '' : '';
    updateTransactionFields();

    render();
    transactionForm.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    // A new one: straight to typing. A change: no keyboard popping up over the form.
    const firstField = MaxTransactions.holdsShares(account) ? 'symbol' : MaxTransactions.isTrade(types[0]) ? 'quantity' : 'amount';
    if (!transaction) fields.namedItem(firstField).focus({ preventScroll: true });
  }

  function closeTransactionForm() {
    transactionFormOpen = false;
    editingTransaction = null;
    render();
  }

  // Shows the fields that fit the type picked.
  function updateTransactionFields() {
    const account = rawAccount(openAccountId);
    const type = transactionForm.elements.namedItem('type').value;
    const isTrade = MaxTransactions.isTrade(type);
    const isMetal = MaxTransactions.isMetalAccount(account);
    const isPaidInTotal = MaxTransactions.holdsShares(account);
    const hasOrigin = isMetal && type === 'buy';
    const isPriced = !hasOrigin || transactionForm.elements.namedItem('origin').value === 'bought';
    document.getElementById('transaction-origin-field').hidden = !hasOrigin;
    document.getElementById('transaction-price-field').hidden = !isPriced;
    document.getElementById('transaction-amount-field').hidden = isTrade;
    document.getElementById('transaction-trade-fields').hidden = !isTrade;
    document.getElementById('transaction-symbol-field').hidden = isMetal;
    document.getElementById('transaction-fee-field').hidden = isPaidInTotal || !isPriced;
    document.getElementById('transaction-total-field').hidden = !isPaidInTotal;
    document.getElementById('transaction-symbol-label').textContent = isPaidInTotal ? translate('Stock or Fund') : translate('Symbol');
    document.getElementById('transaction-paid-label').textContent = (type === 'sell' ? translate('Total Received') : translate('Total Paid')) + ' (' + account.currency + ')';
    document.getElementById('transaction-paid-hint').textContent = type === 'sell' ? translate('What reached you, after the fees and taxes.') : translate('All it cost you, with the fees and taxes.');
    document.getElementById('transaction-amount-label').textContent = (type === 'valuation' ? translate('Account Value') : translate('Amount')) + ' (' + account.currency + ')';
    document.getElementById('transaction-quantity-label').textContent = isMetal ? translate('Grams') : translate('Shares');
    document.getElementById('transaction-price-label').textContent = (isMetal ? translate('Price per Gram') : translate('Price per Share')) + ' (' + account.currency + ')';
    document.getElementById('transaction-fee-label').textContent = translate('Fee') + ' (' + account.currency + ')';
    const hint = document.getElementById('transaction-hint');
    if (type === 'valuation') hint.textContent = translate('What the whole account is worth that day. The change counts as a gain or a loss, not as money put in.');
    else if (isTrade && isPaidInTotal) hint.textContent = translate('What you buy counts as money put into the account, what you sell as money taken out. Its value follows the market.');
    else if (!isTrade && account.type === 'Investment Account' && !MaxTransactions.takesTrades(account, data.transactions)) hint.textContent = translate('To enter the stocks or funds you buy, set “Its value” to “From its stocks and funds”, with the pencil of the account.');
    else if (isTrade && !isMetal) hint.textContent = translate('Shares are bought and sold with money already in the account, so its value stays the same. A valuation updates it.');
    else hint.textContent = '';
    hint.hidden = !hint.textContent;
    if (isTrade && !isMetal) loadMarketAssets();
    symbolPicker.close();
    updateTransactionHints();
  }

  // What follows from the fields typed so far.
  function updateTransactionHints() {
    updateOriginHint();
    updateSymbolChoices();
    updateSymbolHint();
    updatePriceHint();
    updateTransactionTotal();
  }

  // What a gift, or metal whose price is not remembered, counts as.
  function updateOriginHint() {
    const hint = document.getElementById('transaction-origin-hint');
    const { type, date, origin, quantity } = transactionInput();
    const account = rawAccount(openAccountId);
    const isAsked = MaxTransactions.isMetalAccount(account) && type === 'buy' && origin !== 'bought' && Boolean(date) && date <= localToday();
    const found = isAsked ? metalPriceOfTransaction(account, date) : null;
    hint.hidden = !isAsked;
    if (!isAsked) hint.textContent = '';
    else if (!found) hint.textContent = found === null ? translate('Loading its market price…') : translate('The market price could not be loaded.');
    else {
      const start = origin === 'gift' ? translate('Counts as yours from that day, not as money you saved.') : translate('The market price stands in.');
      hint.textContent = start + ' ' + translate('Worth {worth}', { worth: metalWorthText(quantity > 0 ? quantity : 1, found, account.currency) });
    }
  }

  // The price a gram counts with on a day (metalPriceFor()); the one stored stays while the day does.
  function metalPriceOfTransaction(account, date) {
    if (editingTransaction && editingTransaction.date === date && MaxValuation.isGift(editingTransaction)) return { price: editingTransaction.unitPrice, isThatDay: true };
    return metalPriceFor(account.metalType, account.currency, date, () => {
      if (transactionFormOpen && rawAccount(openAccountId)) updateTransactionHints();
    });
  }

  // What the trade typed so far costs or brings, or, when the total is typed, its fee.
  function updateTransactionTotal() {
    const input = transactionInput();
    const account = rawAccount(openAccountId);
    if (MaxTransactions.isTrade(input.type) && MaxTransactions.holdsShares(account)) {
      const isComplete = input.quantity > 0 && input.unitPrice > 0 && input.total > 0;
      const sharesValue = input.quantity * input.unitPrice;
      const fee = isComplete ? MaxTransactions.tradeFee(input.type, input.quantity, input.unitPrice, input.total, account.currency) : null;
      const sharesValueText = translate('Shares {amount}', { amount: money(sharesValue, account.currency) });
      transactionTotal.hidden = !isComplete;
      if (!isComplete) transactionTotal.textContent = '';
      else if (fee == null) transactionTotal.textContent = sharesValueText + ' · ' + (input.type === 'buy' ? translate('the total is less than that') : translate('the total is more than that'));
      else if (fee === 0) transactionTotal.textContent = sharesValueText + ' · ' + translate('No fees');
      else transactionTotal.textContent = sharesValueText + ' · ' + translate('Fees {amount}', { amount: money(fee, account.currency) }) + ' (' + MaxFormat.number((fee / sharesValue) * 100, { maximumFractionDigits: 2 }) + '%)';
      return;
    }
    const isPriced = !(MaxTransactions.isMetalAccount(account) && input.type === 'buy' && input.origin !== 'bought');
    const isComplete = isPriced && MaxTransactions.isTrade(input.type) && input.quantity > 0 && input.unitPrice > 0 && !Number.isNaN(input.fee);
    const amount = isComplete ? MaxTransactions.tradeAmount(input.type, input.quantity, input.unitPrice, input.fee) : 0;
    const { currency } = account;
    transactionTotal.textContent = isComplete ? (input.type === 'buy' ? translate('Costs {amount}', { amount: money(amount, currency) }) : translate('Brings {amount}', { amount: money(-amount, currency) })) : '';
    transactionTotal.hidden = !isComplete;
  }

  // Randata's stocks and ETFs: the copy kept on this device, else a new one. Without them the
  // symbol of an account updated by hand is typed with no suggestions.
  async function loadMarketAssets() {
    if (marketAssets || marketAssetsLoading) return;
    marketAssetsLoading = true;
    try {
      const { overview } = (await MaxWallStreetStore.savedOverview()) || (await MaxWallStreetStore.fetchOverview());
      marketAssets = new Map(overview.assets.filter((asset) => asset.type === 'stock' || asset.type === 'etf').map((asset) => [asset.symbol.toUpperCase(), asset]));
    } catch (error) {
      // tried again the next time the form shows the symbol
    } finally {
      marketAssetsLoading = false;
      if (transactionFormOpen && rawAccount(openAccountId)) updateTransactionHints();
    }
  }

  // What the symbol field offers: what the account holds that day for a sale, when all it holds is
  // recorded; else every stock and fund of Randata.
  function updateSymbolChoices() {
    const account = rawAccount(openAccountId);
    const { type, date } = transactionInput();
    const choiceOf = (symbol) => {
      const asset = marketAssets && marketAssets.get(symbol);
      return { symbol: asset ? asset.symbol : symbol, name: asset ? asset.name : '', kind: asset ? ASSET_KINDS[asset.type] : '' };
    };
    if (type === 'sell' && MaxTransactions.holdsShares(account)) {
      const others = data.transactions.filter((transaction) => transaction.accountId === account.id && !(editingTransaction && transaction.id === editingTransaction.id));
      const holdings = MaxValuation.holdingsOf(others, date || localToday());
      return symbolPicker.setAssets(holdings.map((holding) => ({ ...choiceOf(holding.symbol), kind: sharesText(holding.shares) })), translate('The account held no shares that day.'));
    }
    symbolPicker.setAssets(marketAssets ? [...marketAssets.keys()].map(choiceOf) : [], marketAssetsLoading ? translate('Loading the list…') : translate('The list could not be loaded. Try again in a moment.'));
  }

  // The market price of the share picked on the day picked, to compare with the price paid.
  function updatePriceHint() {
    const account = rawAccount(openAccountId);
    const input = transactionInput();
    const asset = marketAssets && marketAssets.get(input.symbol.trim().toUpperCase());
    const isAsked = Boolean(asset) && MaxTransactions.isTrade(input.type) && MaxTransactions.holdsShares(account) && Boolean(input.date) && input.date <= localToday();
    const asked = isAsked ? [asset.symbol, input.date, account.currency].join(' ') : '';
    if (asked !== marketPriceAsked) {
      marketPriceAsked = asked;
      marketPriceFound = null;
      if (asked) loadMarketPrice(asked, asset.symbol, input.date, account);
    }

    const texts = [];
    const quoteCurrency = asset ? MaxMarket.quoteOf(asset.symbol).currency : null;
    if (isAsked && quoteCurrency !== account.currency) texts.push(translate('It trades in {quoteCurrency}: enter the price in {currency}.', { quoteCurrency, currency: account.currency }));
    if (marketPriceFound) {
      texts.push(translate('Market price that day: {price}.', { price: money(marketPriceFound, account.currency) }));
      const factor = input.unitPrice > 0 ? input.unitPrice / marketPriceFound : 1;
      if (factor > UNLIKELY_PRICE_FACTOR || factor < 1 / UNLIKELY_PRICE_FACTOR) texts.push(translate('Yours is far from it. If the share was split since, enter the shares and the price as they are after the split.'));
    }
    priceHint.textContent = texts.join(' ');
    priceHint.hidden = !texts.length;
  }

  async function loadMarketPrice(asked, symbol, date, account) {
    const symbols = MaxMarket.symbolsOf({ user: data.user, accounts: [account], transactions: [{ accountId: account.id, symbol }] });
    const dayRates = await MaxMarket.loadOn(date, localToday(), symbols);
    // Another share or day was picked meanwhile, or the form was closed.
    if (asked !== marketPriceAsked || !rawAccount(openAccountId)) return;
    marketPriceFound = dayRates ? dayRates.sharePrice(symbol, account.currency) : null;
    updatePriceHint();
  }

  // The name of the symbol typed, or a word of warning when Randata does not know it.
  function updateSymbolHint() {
    const symbol = transactionForm.elements.namedItem('symbol').value.trim().toUpperCase();
    const asset = marketAssets && marketAssets.get(symbol);
    const isPicked = MaxTransactions.holdsShares(rawAccount(openAccountId));
    if (!symbol) symbolHint.textContent = isPicked ? '' : translate('As on Wall Street: AAPL, or NESN.SW for a Swiss share.');
    else if (asset) symbolHint.textContent = asset.name || asset.symbol;
    else if (!marketAssets || isPicked) symbolHint.textContent = '';
    else symbolHint.textContent = translate('Not one of Wall Street’s symbols: no market price will show for it.');
    symbolHint.hidden = !symbolHint.textContent;
  }

  // The form's fields; a number is null when empty and NaN when it is not one.
  function transactionInput() {
    const fields = transactionForm.elements;
    const type = fields.namedItem('type').value;
    const amountText = fields.namedItem('amount').value.trim();
    // Only a valuation can be below zero (an overdrawn account).
    const isNegative = type === 'valuation' && /^[-−]/.test(amountText);
    const amount = parseNumber(isNegative ? amountText.substring(1) : amountText, AMOUNT_DECIMALS);
    return {
      type,
      date: fields.namedItem('date').value,
      amount: isNegative && amount != null ? -amount : amount,
      origin: fields.namedItem('origin').value,
      symbol: fields.namedItem('symbol').value,
      quantity: parseNumber(fields.namedItem('quantity').value, QUANTITY_DECIMALS),
      unitPrice: parseNumber(fields.namedItem('unitprice').value, QUANTITY_DECIMALS),
      fee: parseNumber(fields.namedItem('fee').value, AMOUNT_DECIMALS),
      total: parseNumber(fields.namedItem('total').value, AMOUNT_DECIMALS),
      notes: fields.namedItem('notes').value.trim(),
    };
  }

  async function saveTransaction() {
    if (changing) return;
    const account = rawAccount(openAccountId);
    const changed = editingTransaction;
    clearErrors(transactionForm);
    const input = transactionInput();
    if (MaxTransactions.isMetalAccount(account) && input.type === 'buy' && input.origin !== 'bought' && input.date) {
      changing = true;
      setBusy(transactionForm, true, translate('Saving…'));
      const known = metalPriceOfTransaction(account, input.date) || (await loadMetalPrice(account.metalType, account.currency, input.date));
      changing = false;
      setBusy(transactionForm, false);
      input.marketPrice = known ? Math.round(known.price * 1e6) / 1e6 : null;
    }
    const { transaction, fieldErrors } = MaxTransactions.build(account, input, {
      existing: changed,
      transactions: data.transactions,
      today: localToday(),
      knownSymbols: marketAssets && new Set(marketAssets.keys()),
    });
    if (fieldErrors) {
      if (!marketAssets && !MaxTransactions.isMetalAccount(account)) loadMarketAssets();
      return refuse(transactionForm, fieldErrors);
    }

    changing = true;
    setBusy(transactionForm, true, translate('Saving…'));
    try {
      const saved = changed ? await ApiClient.updateTransaction(changed.id, transaction) : await ApiClient.createTransaction(transaction);
      data = { ...data, transactions: [...data.transactions.filter((existing) => existing.id !== saved.id), saved] };
      closeTransactionForm();
      announce('transactions-status', changed ? translate('Saved.') : translate('Added.'));
    } catch (error) {
      if (error.status === 401) return goToSignIn();
      showErrors(transactionForm, error);
    } finally {
      changing = false;
      setBusy(transactionForm, false);
    }
  }

  async function deleteTransaction() {
    const transaction = editingTransaction;
    const account = rawAccount(openAccountId);
    if (changing || !transaction) return;
    const type = inSentence(MaxTransactions.typeName(transaction));
    const question = translate('Delete the {type} of {day} ({amount})?', {
      type: transaction.symbol ? translate('{type} of {symbol}', { type, symbol: transaction.symbol }) : type,
      day: dayLabel(transaction.date, localToday()),
      amount: money(Math.abs(transaction.amount), account.currency),
    });
    if (!confirm(question + '\n\n' + translate('This cannot be undone.'))) return;

    const deleteButton = transactionForm.querySelector('[data-delete]');
    const idleText = deleteButton.textContent;
    changing = true;
    deleteButton.disabled = true;
    deleteButton.textContent = translate('Deleting…');
    try {
      try {
        await ApiClient.deleteTransaction(transaction.id);
      } catch (error) {
        // Deleted meanwhile (on another device, for example): gone all the same.
        if (error.status !== 404) throw error;
      }
      data = { ...data, transactions: data.transactions.filter((existing) => existing.id !== transaction.id) };
      closeTransactionForm();
      announce('transactions-status', translate('Deleted.'));
    } catch (error) {
      if (error.status === 401) return goToSignIn();
      showErrors(transactionForm, error);
    } finally {
      changing = false;
      deleteButton.disabled = false;
      deleteButton.textContent = idleText;
    }
  }

  // ==================== Loading ====================

  // Rates of many past days arrive together: the page is drawn once for all of them.
  let renderTimer = null;
  function renderSoon() {
    if (renderTimer != null) return;
    renderTimer = setTimeout(() => {
      renderTimer = null;
      render();
    });
  }

  async function loadPastRatesOf(day, today) {
    const symbols = MaxMarket.symbolsOf(data);
    const symbolsText = symbols.join(' ');
    // The first account or asset in a new currency or metal: the rates loaded do not have it.
    if (symbolsText !== pastRatesSymbols) {
      pastRatesSymbols = symbolsText;
      pastRatesByDay.clear();
      pastRatesLoading.clear();
    }
    if (pastRatesByDay.has(day) || pastRatesLoading.has(day)) return;
    pastRatesLoading.add(day);
    const loaded = await MaxMarket.loadOn(day, today, symbols);
    // Asked again meanwhile, with other symbols.
    if (symbolsText !== pastRatesSymbols) return;
    pastRatesLoading.delete(day);
    pastRatesByDay.set(day, loaded);
    renderSoon();
  }

  async function loadRates() {
    ratesState = 'loading';
    render();
    rates = (await MaxMarket.load(localToday())) || rates;
    ratesState = rates ? 'ready' : 'failed';
    render();
  }

  // Asked only when something is in another currency or is priced by the market, and there is no
  // recent copy: when the page opens, and once an account or a transaction needs them first.
  async function loadNeededRates() {
    const saved = MaxMarket.savedRates();
    if (ratesState === 'loading' || (rates && saved && saved.isFresh)) return;
    if (MaxValuation.buildDashboard(data, rates, localToday()).needsRates) await loadRates();
  }

  async function start() {
    if (loading) return;
    if (!ApiClient.hasSession()) return goToSignIn();

    loading = true;
    // Rates of a past day that could not be loaded are asked again.
    pastRatesByDay.forEach((loaded, day) => {
      if (!loaded) pastRatesByDay.delete(day);
    });
    priceHistory.askAgain();
    if (!data) showView('loading');
    try {
      data = await ApiClient.loadData(COLLECTIONS);
      // The account being changed: its form stays open with what was typed, unless it was
      // deleted meanwhile (on another device, for example).
      if (editingAccount) {
        editingAccount = rawAccount(editingAccount.id);
        if (!editingAccount) accountFormOpen = false;
      }
      if (editingTransaction) {
        editingTransaction = data.transactions.find((transaction) => transaction.id === editingTransaction.id) || null;
        if (!editingTransaction) transactionFormOpen = false;
      }
      assetPanel.dataLoaded();
      if (portfolioFormMode === 'change' && !rawPortfolio(shownPortfolioId)) portfolioFormMode = null;

      const saved = MaxMarket.savedRates();
      if (saved) rates = saved.rates;
      showRefreshError(null);
      render();
      showView('content');
      await loadNeededRates();
    } catch (error) {
      if (error.status === 401) return goToSignIn();
      // A refresh that failed keeps what is on screen and says why.
      if (data) showRefreshError(error);
      else showLoadError(error);
    } finally {
      loading = false;
    }
  }

  // ==================== Events ====================

  document.getElementById('portfolios-retry').addEventListener('click', start);

  // The installed app has no browser pull to refresh: pulling the page down fetches the data again.
  MaxPullRefresh.enable({ refresh: start, isBusy: () => loading || changing });

  // Using the portfolio a computer shows first picks it, as its row in the list does: a save that
  // makes another one the largest then does not put that one in its place. Before the click does its work.
  detailView.addEventListener('click', () => {
    if (selectedId || !shownPortfolioId) return;
    selectedId = shownPortfolioId;
    history.replaceState(null, '', addressFor(selectedId));
  }, true);

  // On a phone showing one portfolio, back goes to the list.
  backLink.addEventListener('click', (event) => {
    if (WIDE_SCREEN.matches || !selectedId) return;
    event.preventDefault();
    closePortfolio();
  });

  // The browser's back and forward: the portfolio in the address.
  window.addEventListener('popstate', () => {
    selectedId = portfolioIdFromAddress();
    openedHere = false;
    if (data) render();
  });

  // A phone turned or a window resized across 900px: one view or both.
  WIDE_SCREEN.addEventListener('change', () => {
    if (data) render();
  });

  document.querySelectorAll('[data-currencies]').forEach((select) => fillSelect(select, CURRENCIES.map((code) => [code, code])));

  newPortfolioButton.addEventListener('click', () => {
    if (!data || changing) return;
    if (portfolioFormMode === 'new') closePortfolioForm();
    else openPortfolioForm('new');
  });
  editPortfolioButton.addEventListener('click', () => {
    if (!data || changing) return;
    if (portfolioFormMode === 'change') closePortfolioForm();
    else openPortfolioForm('change');
  });
  clearFieldErrorOnInput(portfolioForm);
  portfolioForm.addEventListener('submit', (event) => {
    event.preventDefault();
    savePortfolio();
  });
  portfolioForm.querySelector('[data-cancel]').addEventListener('click', closePortfolioForm);
  portfolioForm.querySelector('[data-delete]').addEventListener('click', deletePortfolio);

  document.getElementById('closed-toggle').addEventListener('click', () => {
    if (!data || changing) return;
    showsClosedAccounts = !showsClosedAccounts;
    renderClosedAccounts(localToday());
  });

  newAccountButton.addEventListener('click', () => {
    if (!data || changing) return;
    if (accountFormOpen && !editingAccount) closeAccountForm();
    else openAccountForm(null);
  });
  clearFieldErrorOnInput(accountForm);
  [accountForm, transactionForm].forEach((form) => fillSelect(form.elements.namedItem('origin'), Object.entries(MaxTransactions.ORIGINS)));
  accountForm.elements.namedItem('type').addEventListener('change', () => updateAccountFields(!editingAccount));
  ['openingdate', 'openingquantity', 'origin', 'metaltype', 'currency'].forEach((name) => accountForm.elements.namedItem(name).addEventListener('input', updateOpeningFields));
  accountForm.elements.namedItem('valuedby').addEventListener('change', () => updateAccountFields(false));
  accountForm.elements.namedItem('innetworth').addEventListener('change', updateAccountSwitches);
  accountForm.elements.namedItem('valueonly').addEventListener('change', updateAccountSwitches);
  accountForm.elements.namedItem('custodian').addEventListener('change', updateCustodianField);
  accountForm.addEventListener('submit', (event) => {
    event.preventDefault();
    saveAccount();
  });
  accountForm.querySelector('[data-cancel]').addEventListener('click', closeAccountForm);
  accountForm.querySelector('[data-close]').addEventListener('click', closeAccount);
  accountForm.querySelector('[data-delete]').addEventListener('click', deleteAccount);

  moreTransactionsButton.addEventListener('click', () => {
    transactionsShown += TRANSACTIONS_SHOWN;
    renderTransactions(rawAccount(openAccountId));
  });
  clearFieldErrorOnInput(transactionForm);
  transactionForm.addEventListener('input', updateTransactionHints);
  transactionForm.elements.namedItem('origin').addEventListener('change', () => {
    clearErrors(transactionForm);
    updateTransactionFields();
  });
  transactionForm.elements.namedItem('type').addEventListener('change', () => {
    clearErrors(transactionForm);
    updateTransactionFields();
  });
  transactionForm.addEventListener('submit', (event) => {
    event.preventDefault();
    saveTransaction();
  });
  transactionForm.querySelector('[data-cancel]').addEventListener('click', closeTransactionForm);
  transactionForm.querySelector('[data-delete]').addEventListener('click', deleteTransaction);

  document.querySelectorAll('[data-detail-period]').forEach((button) => {
    button.addEventListener('click', () => {
      if (!data || button.dataset.detailPeriod === detailPeriod) return;
      detailPeriod = button.dataset.detailPeriod;
      render();
    });
  });

  // Numbers written another way (js/preferences.js).
  MaxPreferences.onChange(() => {
    if (data) render();
  });

  start();
})();
