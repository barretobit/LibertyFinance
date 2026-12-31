/* ===== LibertyFinance API client =====
 *
 * Talks to the LibertyFinance API (repository LibertyFinanceApi).
 *
 * Sign in and create account return a session key. It is kept in this browser's
 * localStorage and sent on every call as "Authorization: Bearer <key>". A header,
 * not a cookie: browsers send it from GitHub Pages to the API, where they would
 * block a cookie from another site (Safari on iPhone always does). The password
 * is never kept.
 *
 * Which API a page talks to depends on where the page is served from:
 *   - the API's own address  -> same origin
 *   - anywhere else          -> the live API, also a local preview on localhost
 *
 * The live API accepts calls only from the origins in its Cors:AllowedOrigins
 * setting: https://libertyfinance.ch, https://barretobit.github.io and
 * http://localhost:8765 (`node server.js`).
 */

const ApiClient = (() => {
  const { translate, translateMessage } = MaxLanguage;
  const LIVE_API_URL = 'https://libertyfinance.runasp.net';
  const SESSION_KEY_STORAGE = 'liberty-finance-session-key';
  // Randata's key, for the management page (js/randata-report.js). It goes with the session.
  const STATUS_KEY_STORAGE = 'liberty-finance-max-status-key';
  // The API answers 451 to countries it refuses (its BlockedCountries setting), and to nothing else.
  const COUNTRY_REFUSED = 451;
  const COUNTRY_REFUSED_PAGE = 'blocked.html';

  function resolveBaseUrl(pageLocation) {
    return pageLocation.origin === LIVE_API_URL ? '' : LIVE_API_URL;
  }

  const baseUrl = resolveBaseUrl(location);

  // ==================== Session key ====================

  // localStorage can be unavailable (blocked storage, some private modes):
  // then the session simply does not survive a page change.
  let sessionKeyInMemory = null;

  function readSessionKey() {
    try {
      return localStorage.getItem(SESSION_KEY_STORAGE) || sessionKeyInMemory;
    } catch (storageError) {
      return sessionKeyInMemory;
    }
  }

  function saveSessionKey(sessionKey) {
    sessionKeyInMemory = sessionKey;
    try {
      localStorage.setItem(SESSION_KEY_STORAGE, sessionKey);
    } catch (storageError) {
      // kept in memory only
    }
  }

  function forgetSessionKey() {
    sessionKeyInMemory = null;
    try {
      localStorage.removeItem(SESSION_KEY_STORAGE);
      localStorage.removeItem(STATUS_KEY_STORAGE);
      sessionStorage.removeItem(STATUS_KEY_STORAGE);
    } catch (storageError) {
      // nothing stored
    }
  }

  // ==================== Requests ====================

  // A failed call. `fieldErrors` maps a field name (name, email, username,
  // password) to its first validation message, when the API sent some. The API answers in English:
  // its messages are translated here.
  class ApiError extends Error {
    constructor(message, status, fieldErrors) {
      super(message);
      this.name = 'ApiError';
      this.status = status;
      this.fieldErrors = fieldErrors || {};
    }
  }

  function errorFromResponse(status, payload) {
    const fieldErrors = {};
    if (payload && payload.errors && typeof payload.errors === 'object') {
      for (const [field, messages] of Object.entries(payload.errors)) {
        if (Array.isArray(messages) && messages.length) fieldErrors[field.toLowerCase()] = translateMessage(String(messages[0]));
      }
    }

    let message = payload && typeof payload.error === 'string' ? translateMessage(payload.error) : '';
    if (!message) {
      if (status === 400) message = translate('Please check the highlighted fields.');
      else if (status === 401) message = translate('Please sign in.');
      else if (status === 404) message = translate('Not found: it may have been deleted.');
      else if (status === 429) message = translate('Too many attempts. Wait a minute and try again.');
      else message = translate('The server had a problem ({status}). Try again later.', { status });
    }
    return new ApiError(message, status, fieldErrors);
  }

  // timeoutSeconds: gives up after it; without it, when the browser does.
  async function request(method, path, body, timeoutSeconds) {
    const options = { method, credentials: 'omit', headers: { Accept: 'application/json' } };
    const sessionKey = readSessionKey();
    if (sessionKey) options.headers.Authorization = 'Bearer ' + sessionKey;
    if (body !== undefined) {
      options.headers['Content-Type'] = 'application/json';
      options.body = JSON.stringify(body);
    }

    const controller = timeoutSeconds ? new AbortController() : null;
    const timer = controller && setTimeout(() => controller.abort(), timeoutSeconds * 1000);
    if (controller) options.signal = controller.signal;

    let response;
    let payload = null;
    try {
      response = await fetch(baseUrl + path, options);
      const contentType = response.headers.get('Content-Type') || '';
      if (contentType.includes('json')) {
        try {
          payload = await response.json();
        } catch (parseError) {
          // Broken off by the time limit: no answer. Anything else: an answer without content.
          if (controller && controller.signal.aborted) throw parseError;
        }
      }
    } catch (networkError) {
      throw new ApiError(controller && controller.signal.aborted ? translate('The server did not answer in time. Try again.') : translate('Cannot reach the server. Check your connection and try again.'), 0);
    } finally {
      if (timer) clearTimeout(timer);
    }

    // The key was refused (expired or signed out elsewhere): stop sending it.
    if (response.status === 401 && sessionKey) forgetSessionKey();
    // The session stays: whoever is only travelling is still signed in at home.
    if (response.status === COUNTRY_REFUSED) location.replace(COUNTRY_REFUSED_PAGE);
    if (!response.ok) throw errorFromResponse(response.status, payload);
    return payload;
  }

  // Register and login answer { token, user }: keep the key, hand back the user.
  async function startSession(path, body) {
    const answer = await request('POST', path, body);
    saveSessionKey(answer.token);
    return answer.user;
  }

  // ==================== Public API ====================

  // The signed-in user, or null when there is no session. Without a key it
  // does not call the server at all.
  async function currentUser() {
    if (!readSessionKey()) return null;
    try {
      return await request('GET', '/auth/me');
    } catch (error) {
      if (error.status === 401) return null;
      throw error;
    }
  }

  // Signs out even when the server cannot be reached: the key is forgotten
  // here, and it expires on the server 30 days after its last use.
  async function logout() {
    try {
      if (readSessionKey()) await request('POST', '/auth/logout');
    } catch (error) {
      // signed out in this browser anyway
    } finally {
      forgetSessionKey();
    }
  }

  // Deletes the signed-in user with everything they have, for good.
  async function deleteUser(currentPassword) {
    await request('DELETE', '/auth/me', { currentPassword });
    forgetSessionKey();
  }

  // True when the session key is in localStorage, so it survives going to another page.
  // False when the browser blocks storage and the key lives only in this page's memory.
  function hasSavedSession() {
    try {
      return Boolean(localStorage.getItem(SESSION_KEY_STORAGE));
    } catch (storageError) {
      return false;
    }
  }

  // ==================== The user's data ====================

  // What a user has, one list per collection.
  const COLLECTIONS = new Set(['custodians', 'portfolios', 'accounts', 'transactions', 'assets', 'asset-history', 'loans', 'incomes', 'expenses', 'debts', 'goals']);

  // Everything the user has.
  const loadAllData = () => loadData([...COLLECTIONS]);

  // A collection's name in the data of a page, where it differs.
  const DATA_KEYS = { 'asset-history': 'assetHistory' };

  // The signed-in user and the collections a page needs, in one call: { user: { id, name, email,
  // username, mainCurrency }, accounts: [...], assetHistory: [...], ... }.
  async function loadData(collections) {
    const unknown = collections.find((collection) => !COLLECTIONS.has(collection));
    if (unknown !== undefined) throw new ApiError('Unknown data: ' + unknown, 0);
    const answer = await request('GET', '/data?collections=' + collections.join(','));
    const data = { user: answer.user };
    collections.forEach((collection) => {
      data[DATA_KEYS[collection] || collection] = answer.collections[collection];
    });
    return data;
  }

  // ==================== Market prices ====================

  // The API waits a moment for Randata, which stops when unused for some time.
  const MARKET_TIMEOUT_SECONDS = 30;

  // Randata's market prices, which the API hands on to signed-in users: Randata itself answers no
  // browser. path: '/overview', '/overview/{symbol}' (null when there are no prices for it) or '/recent'.
  const loadMarket = (path) => request('GET', '/market' + path, undefined, MARKET_TIMEOUT_SECONDS);

  // ==================== Incomes and expenses ====================

  // Only the fields the API stores are sent: it sets the id and the times.
  // An income: { month: 'YYYY-MM', date: 'YYYY-MM-DD' in that month or null, source, amount,
  // currency, notes }.
  function incomeBody(income) {
    return { month: income.month, date: income.date || null, source: income.source, amount: income.amount, currency: income.currency, notes: income.notes || '' };
  }

  // A planned expense: { year, description, amount, currency, frequency: 'monthly', 'yearly'
  // or 'once', paymentMonth: 1 to 12 or null (never for monthly ones, always for once), notes }.
  function expenseBody(expense) {
    const paymentMonth = expense.frequency === 'monthly' ? null : expense.paymentMonth || null;
    return { year: expense.year, description: expense.description, amount: expense.amount, currency: expense.currency, frequency: expense.frequency, paymentMonth, notes: expense.notes || '' };
  }

  // ==================== Portfolios, accounts and custodians ====================

  // A portfolio: { name, description }.
  function portfolioBody(portfolio) {
    return { name: portfolio.name, description: portfolio.description || '' };
  }

  // A custodian (bank, broker): { name, notes }.
  function custodianBody(custodian) {
    return { name: custodian.name, notes: custodian.notes || '' };
  }

  // An account: see AccountDto in the API. metalType only for Precious Metal accounts;
  // openingCostBasis and openingQuantity null when not given; automaticValues: worth its shares or
  // its metal at the market price; disabledOn: the day it was closed, null while it is open.
  function accountBody(account) {
    return {
      portfolioId: account.portfolioId,
      custodianId: account.custodianId || null,
      name: account.name,
      type: account.type,
      currency: account.currency,
      metalType: account.type === 'Precious Metal' ? account.metalType : null,
      openingDate: account.openingDate,
      openingValue: account.openingValue || 0,
      openingCostBasis: account.openingCostBasis == null ? null : account.openingCostBasis,
      openingQuantity: account.openingQuantity == null ? null : account.openingQuantity,
      trackPerformance: account.trackPerformance !== false,
      valueOnly: Boolean(account.valueOnly),
      automaticValues: account.type === 'Precious Metal' || Boolean(account.automaticValues),
      includeInNetWorth: account.includeInNetWorth !== false,
      includeInLiquidNetWorth: account.includeInLiquidNetWorth !== false,
      notes: account.notes || '',
      disabledOn: account.disabledOn || null,
    };
  }

  // An asset, sold when saleDate and saleValue are set. mortgageAtPurchase: from before the loans.
  // buyingCosts: tax, notary, agent; the API keeps what it has when it gets null.
  // depreciationPercent: what it loses a year, negative when it gains.
  function assetBody(asset) {
    const given = (value) => (value == null ? null : value);
    return {
      accountId: asset.accountId,
      name: asset.name,
      currency: asset.currency,
      purchaseDate: asset.purchaseDate,
      purchaseValue: asset.purchaseValue,
      mortgageAtPurchase: given(asset.mortgageAtPurchase),
      buyingCosts: given(asset.buyingCosts),
      depreciationPercent: asset.depreciationPercent,
      ownershipPercent: asset.ownershipPercent,
      saleDate: asset.saleDate || null,
      saleValue: given(asset.saleValue),
    };
  }

  // kind: 'value', one per asset and day, or 'mortgage', what is owed of the loan loanId, one per
  // loan and day.
  function assetHistoryBody(entry) {
    return { assetId: entry.assetId, kind: entry.kind, loanId: entry.loanId || null, date: entry.date, amount: entry.amount };
  }

  // A mortgage of an asset. goesDown: by itself every month, by ratePercent (a year) and
  // monthlyPayment; without it both are null. What is owed is in the asset's history.
  function loanBody(loan) {
    const terms = loan.goesDown ? { ratePercent: loan.ratePercent, monthlyPayment: loan.monthlyPayment } : { ratePercent: null, monthlyPayment: null };
    return { assetId: loan.assetId, name: loan.name, goesDown: Boolean(loan.goesDown), ...terms };
  }

  // A transaction: { accountId, type: 'deposit', 'withdrawal', 'valuation', 'buy' or 'sell', date:
  // 'YYYY-MM-DD', amount (signed), symbol, quantity, unitPrice, fee, notes }. The trade fields are
  // null when not given (see js/transactions.js).
  function transactionBody(transaction) {
    const given = (value) => (value == null ? null : value);
    return {
      accountId: transaction.accountId,
      type: transaction.type,
      date: transaction.date,
      amount: transaction.amount,
      symbol: transaction.symbol || null,
      quantity: given(transaction.quantity),
      unitPrice: given(transaction.unitPrice),
      fee: given(transaction.fee),
      notes: transaction.notes || '',
    };
  }

  // A debt: { description, person, direction: 'owe' (the user owes) or 'owed' (owed to the
  // user), amount, currency, date: 'YYYY-MM-DD', notes }.
  function debtBody(debt) {
    return { description: debt.description, person: debt.person || '', direction: debt.direction, amount: debt.amount, currency: debt.currency, date: debt.date, notes: debt.notes || '' };
  }

  // A savings goal: { name, target (in the main currency), priority (1 is funded first),
  // allocations: [{ accountId, sharePercent: 0 to 100 }] in the order they are drawn on }.
  function goalBody(goal) {
    return {
      name: goal.name,
      target: goal.target,
      priority: goal.priority,
      allocations: (goal.allocations || []).map((allocation) => ({ accountId: allocation.accountId, sharePercent: allocation.sharePercent })),
    };
  }

  // /{collection}, or /{collection}/{id}.
  function itemPath(collection, id) {
    return '/' + collection + (id === undefined ? '' : '/' + encodeURIComponent(String(id)));
  }

  return {
    baseUrl,
    resolveBaseUrl,
    ApiError,
    // For the game (js/game-api.js), which knows its own addresses.
    request,
    hasSession: () => Boolean(readSessionKey()),
    hasSavedSession,
    currentUser,
    loadData,
    loadAllData,
    loadMarket,
    // Each answers with what the API stored (with its id); delete answers nothing.
    createIncome: (income) => request('POST', itemPath('incomes'), incomeBody(income)),
    updateIncome: (id, income) => request('PUT', itemPath('incomes', id), incomeBody(income)),
    deleteIncome: (id) => request('DELETE', itemPath('incomes', id)),
    createExpense: (expense) => request('POST', itemPath('expenses'), expenseBody(expense)),
    updateExpense: (id, expense) => request('PUT', itemPath('expenses', id), expenseBody(expense)),
    deleteExpense: (id) => request('DELETE', itemPath('expenses', id)),
    createDebt: (debt) => request('POST', itemPath('debts'), debtBody(debt)),
    updateDebt: (id, debt) => request('PUT', itemPath('debts', id), debtBody(debt)),
    deleteDebt: (id) => request('DELETE', itemPath('debts', id)),
    // Refused (409) for a portfolio with accounts and for an account that ever held anything: that one
    // is closed instead (updateAccount() with disabledOn), so its history stays.
    createPortfolio: (portfolio) => request('POST', itemPath('portfolios'), portfolioBody(portfolio)),
    updatePortfolio: (id, portfolio) => request('PUT', itemPath('portfolios', id), portfolioBody(portfolio)),
    deletePortfolio: (id) => request('DELETE', itemPath('portfolios', id)),
    createCustodian: (custodian) => request('POST', itemPath('custodians'), custodianBody(custodian)),
    updateCustodian: (id, custodian) => request('PUT', itemPath('custodians', id), custodianBody(custodian)),
    // Its accounts stay, without a custodian.
    deleteCustodian: (id) => request('DELETE', itemPath('custodians', id)),
    // A goal is saved with its allocations; deleting it keeps the accounts.
    createGoal: (goal) => request('POST', itemPath('goals'), goalBody(goal)),
    updateGoal: (id, goal) => request('PUT', itemPath('goals', id), goalBody(goal)),
    deleteGoal: (id) => request('DELETE', itemPath('goals', id)),
    createAccount: (account) => request('POST', itemPath('accounts'), accountBody(account)),
    updateAccount: (id, account) => request('PUT', itemPath('accounts', id), accountBody(account)),
    deleteAccount: (id) => request('DELETE', itemPath('accounts', id)),
    createTransaction: (transaction) => request('POST', itemPath('transactions'), transactionBody(transaction)),
    updateTransaction: (id, transaction) => request('PUT', itemPath('transactions', id), transactionBody(transaction)),
    deleteTransaction: (id) => request('DELETE', itemPath('transactions', id)),
    createAsset: (asset) => request('POST', itemPath('assets'), assetBody(asset)),
    updateAsset: (id, asset) => request('PUT', itemPath('assets', id), assetBody(asset)),
    // Deletes its loans and its history too.
    deleteAsset: (id) => request('DELETE', itemPath('assets', id)),
    createAssetHistory: (entry) => request('POST', itemPath('asset-history'), assetHistoryBody(entry)),
    updateAssetHistory: (id, entry) => request('PUT', itemPath('asset-history', id), assetHistoryBody(entry)),
    deleteAssetHistory: (id) => request('DELETE', itemPath('asset-history', id)),
    createLoan: (loan) => request('POST', itemPath('loans'), loanBody(loan)),
    updateLoan: (id, loan) => request('PUT', itemPath('loans', id), loanBody(loan)),
    // Deletes its balances too.
    deleteLoan: (id) => request('DELETE', itemPath('loans', id)),
    login: (login, password) => startSession('/auth/login', { login, password }),
    register: (details) =>
      startSession('/auth/register', {
        name: details.name,
        email: details.email,
        username: details.username,
        password: details.password,
        mainCurrency: details.mainCurrency,
      }),
    logout,
    // The currency the totals show in. Answers the user, as updateUser() does.
    updateMainCurrency: (mainCurrency) => request('PUT', '/auth/main-currency', { mainCurrency }),
    // What a user changes about their own login. Each needs the current password, but ending the
    // sessions on the other devices. A wrong one is a field error (currentpassword).
    updateUser: ({ name, email, username }, currentPassword) => request('PUT', '/auth/me', { name, email, username, currentPassword }),
    // Both answer { endedCount }: how many other devices were signed out.
    changePassword: (currentPassword, newPassword) => request('PUT', '/auth/password', { currentPassword, newPassword }),
    endOtherSessions: () => request('DELETE', '/auth/sessions'),
    deleteUser,
  };
})();
