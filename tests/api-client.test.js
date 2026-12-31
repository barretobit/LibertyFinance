// LibertyFinance API client: js/api-client.js (Max)
const { loadScripts, test, assert } = require('./helpers');

const localPage = { origin: 'http://localhost:8765', hostname: 'localhost' };
const SESSION_KEY_STORAGE = 'liberty-finance-session-key';
const user = { id: 1, name: 'Test', email: 'test@example.com', username: 'test' };

// A fake fetch that records each call and answers with the given status and JSON body.
function fakeFetch(status, body) {
  const calls = [];
  const fetch = async (url, options) => {
    calls.push({ url, options });
    return {
      ok: status >= 200 && status < 300,
      status,
      headers: { get: (name) => (name === 'Content-Type' && body !== undefined ? 'application/json; charset=utf-8' : null) },
      json: async () => body,
    };
  };
  return { fetch, calls };
}

function fakeLocalStorage(initial = {}) {
  const items = { ...initial };
  return {
    items,
    getItem: (key) => (key in items ? items[key] : null),
    setItem: (key, value) => {
      items[key] = String(value);
    },
    removeItem: (key) => {
      delete items[key];
    },
  };
}

function loadClient(fetch, storage = fakeLocalStorage(), pageLocation = localPage) {
  return loadScripts(['js/api-client.js'], ['ApiClient'], { location: pageLocation, fetch, localStorage: storage }).ApiClient;
}

test('a page on localhost talks to the live API', () => {
  const ApiClient = loadClient(fakeFetch(200).fetch);
  assert.strictEqual(ApiClient.resolveBaseUrl({ origin: 'http://localhost:8765', hostname: 'localhost' }), 'https://libertyfinance.runasp.net');
  assert.strictEqual(ApiClient.resolveBaseUrl({ origin: 'http://127.0.0.1:8765', hostname: '127.0.0.1' }), 'https://libertyfinance.runasp.net');
});

test('a page served by the API itself uses the same origin, any other page the live API', () => {
  const ApiClient = loadClient(fakeFetch(200).fetch);
  assert.strictEqual(ApiClient.resolveBaseUrl({ origin: 'https://libertyfinance.runasp.net', hostname: 'libertyfinance.runasp.net' }), '');
  assert.strictEqual(ApiClient.resolveBaseUrl({ origin: 'https://barretobit.github.io', hostname: 'barretobit.github.io' }), 'https://libertyfinance.runasp.net');
});

test('login posts JSON without cookies, keeps the session key and returns the user', async () => {
  const { fetch, calls } = fakeFetch(200, { token: 'key-123', user });
  const storage = fakeLocalStorage();
  const ApiClient = loadClient(fetch, storage);

  assert.deepStrictEqual(await ApiClient.login('test', 'a long password'), user);
  assert.strictEqual(calls[0].url, 'https://libertyfinance.runasp.net/auth/login');
  assert.strictEqual(calls[0].options.method, 'POST');
  assert.strictEqual(calls[0].options.credentials, 'omit');
  assert.strictEqual(calls[0].options.headers.Authorization, undefined);
  assert.deepStrictEqual(JSON.parse(calls[0].options.body), { login: 'test', password: 'a long password' });
  assert.strictEqual(storage.items[SESSION_KEY_STORAGE], 'key-123');
  assert.strictEqual(ApiClient.hasSession(), true);
});

test('register sends only the four account fields and keeps the session key', async () => {
  const { fetch, calls } = fakeFetch(201, { token: 'key-456', user });
  const storage = fakeLocalStorage();
  const ApiClient = loadClient(fetch, storage);

  assert.deepStrictEqual(await ApiClient.register({ name: 'N', email: 'e@example.com', username: 'u_1', password: 'p'.repeat(12), extra: 'dropped' }), user);
  assert.deepStrictEqual(Object.keys(JSON.parse(calls[0].options.body)), ['name', 'email', 'username', 'password']);
  assert.strictEqual(storage.items[SESSION_KEY_STORAGE], 'key-456');
});

test('a stored session key goes in the Authorization header', async () => {
  const { fetch, calls } = fakeFetch(200, user);
  const ApiClient = loadClient(fetch, fakeLocalStorage({ [SESSION_KEY_STORAGE]: 'key-789' }));

  assert.deepStrictEqual(await ApiClient.currentUser(), user);
  assert.strictEqual(calls[0].url, 'https://libertyfinance.runasp.net/auth/me');
  assert.strictEqual(calls[0].options.headers.Authorization, 'Bearer key-789');
});

test('currentUser without a session key does not call the server', async () => {
  const { fetch, calls } = fakeFetch(200, user);
  const ApiClient = loadClient(fetch);

  assert.strictEqual(await ApiClient.currentUser(), null);
  assert.strictEqual(calls.length, 0);
});

test('a refused session key is forgotten', async () => {
  const storage = fakeLocalStorage({ [SESSION_KEY_STORAGE]: 'expired-key' });
  const ApiClient = loadClient(fakeFetch(401).fetch, storage);

  assert.strictEqual(await ApiClient.currentUser(), null);
  assert.strictEqual(SESSION_KEY_STORAGE in storage.items, false);
  assert.strictEqual(ApiClient.hasSession(), false);
});

test('logout ends the session on the server and forgets the key', async () => {
  const { fetch, calls } = fakeFetch(204);
  const storage = fakeLocalStorage({ [SESSION_KEY_STORAGE]: 'key-1' });
  const ApiClient = loadClient(fetch, storage);

  await ApiClient.logout();
  assert.strictEqual(calls[0].url, 'https://libertyfinance.runasp.net/auth/logout');
  assert.strictEqual(calls[0].options.headers.Authorization, 'Bearer key-1');
  assert.strictEqual(SESSION_KEY_STORAGE in storage.items, false);
});

test('a change of the login sends the current password in the body', async () => {
  const { fetch, calls } = fakeFetch(200, { endedCount: 2 });
  const storage = fakeLocalStorage({ [SESSION_KEY_STORAGE]: 'key-1' });
  const ApiClient = loadClient(fetch, storage);

  await ApiClient.updateUser({ ...user, extra: 'dropped' }, 'the current one');
  assert.deepStrictEqual(await ApiClient.changePassword('the current one', 'the next long one'), { endedCount: 2 });
  await ApiClient.endOtherSessions();
  assert.deepStrictEqual(
    calls.map((call) => call.options.method + ' ' + call.url.replace(ApiClient.baseUrl, '') + ' ' + (call.options.body || '')),
    [
      'PUT /auth/me {"name":"Test","email":"test@example.com","username":"test","currentPassword":"the current one"}',
      'PUT /auth/password {"currentPassword":"the current one","newPassword":"the next long one"}',
      'DELETE /auth/sessions ',
    ],
  );
  assert.strictEqual(ApiClient.hasSession(), true, 'this device stays signed in');
});

test('deleting the user forgets the session key, unless the API refused it', async () => {
  const storage = fakeLocalStorage({ [SESSION_KEY_STORAGE]: 'key-1' });
  const refusing = loadClient(fakeFetch(400, { errors: { currentPassword: ['This is not your current password.'] } }).fetch, storage);
  await assert.rejects(refusing.deleteUser('wrong'), (error) => error.fieldErrors.currentpassword === 'This is not your current password.');
  assert.strictEqual(refusing.hasSession(), true);

  const { fetch, calls } = fakeFetch(204);
  const ApiClient = loadClient(fetch, storage);
  await ApiClient.deleteUser('the current one');
  assert.strictEqual(calls[0].options.method + ' ' + calls[0].url.replace(ApiClient.baseUrl, '') + ' ' + calls[0].options.body, 'DELETE /auth/me {"currentPassword":"the current one"}');
  assert.strictEqual(ApiClient.hasSession(), false);
});

test('logout still signs out in the browser when the server cannot be reached', async () => {
  const storage = fakeLocalStorage({ [SESSION_KEY_STORAGE]: 'key-2' });
  const ApiClient = loadClient(async () => {
    throw new TypeError('Failed to fetch');
  }, storage);

  await ApiClient.logout();
  assert.strictEqual(SESSION_KEY_STORAGE in storage.items, false);
});

test('blocked storage keeps the session key in memory for this page', async () => {
  const blockedStorage = {
    getItem: () => {
      throw new Error('SecurityError');
    },
    setItem: () => {
      throw new Error('SecurityError');
    },
    removeItem: () => {
      throw new Error('SecurityError');
    },
  };
  const { fetch, calls } = fakeFetch(200, { token: 'memory-key', user });
  const ApiClient = loadClient(fetch, blockedStorage);

  await ApiClient.login('test', 'a long password');
  await ApiClient.currentUser();
  assert.strictEqual(calls[1].options.headers.Authorization, 'Bearer memory-key');
});

test('the API error message is kept', async () => {
  const ApiClient = loadClient(fakeFetch(401, { error: 'Invalid login or password.' }).fetch);
  await assert.rejects(ApiClient.login('x', 'y'), (error) => error.status === 401 && error.message === 'Invalid login or password.');
});

test('a refused country leads to its own page, and the session stays', async () => {
  const storage = fakeLocalStorage({ [SESSION_KEY_STORAGE]: 'key-1' });
  const opened = [];
  const page = { ...localPage, replace: (address) => opened.push(address) };
  const ApiClient = loadClient(fakeFetch(451, { error: 'Liberty Finance is not available in your country.' }).fetch, storage, page);

  await assert.rejects(ApiClient.currentUser(), (error) => error.status === 451);
  assert.deepStrictEqual(opened, ['blocked.html']);
  assert.strictEqual(ApiClient.hasSession(), true);
});

test('validation errors become one message per field', async () => {
  const problem = { status: 400, errors: { email: ['Email is not valid.'], Password: ['Too short.', 'Second message.'] } };
  const ApiClient = loadClient(fakeFetch(400, problem).fetch);
  await assert.rejects(ApiClient.register({}), (error) => {
    assert.strictEqual(error.status, 400);
    assert.deepStrictEqual(error.fieldErrors, { email: 'Email is not valid.', password: 'Too short.' });
    return true;
  });
});

test('a rate-limited answer without a body still gets a readable message', async () => {
  const ApiClient = loadClient(fakeFetch(429).fetch);
  await assert.rejects(ApiClient.login('x', 'y'), (error) => error.status === 429 && /Too many attempts/.test(error.message));
});

test('an unreachable server is reported with status 0, and currentUser does not hide it', async () => {
  const ApiClient = loadClient(
    async () => {
      throw new TypeError('Failed to fetch');
    },
    fakeLocalStorage({ [SESSION_KEY_STORAGE]: 'key-3' })
  );
  await assert.rejects(ApiClient.currentUser(), (error) => error.status === 0 && /Cannot reach the server/.test(error.message));
});

test('hasSavedSession tells a stored session key from one kept only in memory', async () => {
  const storage = fakeLocalStorage();
  const ApiClient = loadClient(fakeFetch(200, { token: 'key-5', user }).fetch, storage);
  assert.strictEqual(ApiClient.hasSavedSession(), false);
  await ApiClient.login('test', 'a long password');
  assert.strictEqual(ApiClient.hasSavedSession(), true);

  const throwing = () => {
    throw new Error('SecurityError');
  };
  const blockedClient = loadClient(fakeFetch(200, { token: 'key-6', user }).fetch, { getItem: throwing, setItem: throwing, removeItem: throwing });
  await blockedClient.login('test', 'a long password');
  assert.strictEqual(blockedClient.hasSession(), true);
  assert.strictEqual(blockedClient.hasSavedSession(), false);
});

test('the main currency: sent when creating an account, and changed without the password', async () => {
  const { fetch, calls } = fakeFetch(200, { token: 'key-7', user: { id: 1, mainCurrency: 'EUR' } });
  const ApiClient = loadClient(fetch, fakeLocalStorage({ [SESSION_KEY_STORAGE]: 'key-7' }));
  await ApiClient.register({ name: 'Ana', email: 'ana@example.com', username: 'ana', password: 'a long password', mainCurrency: 'EUR' });
  await ApiClient.updateMainCurrency('USD');
  assert.strictEqual(JSON.parse(calls[0].options.body).mainCurrency, 'EUR');
  assert.strictEqual(calls[1].options.method + ' ' + calls[1].url, 'PUT https://libertyfinance.runasp.net/auth/main-currency');
  assert.deepStrictEqual(JSON.parse(calls[1].options.body), { mainCurrency: 'USD' });
});

test('something missing gets a readable message', async () => {
  const ApiClient = loadClient(fakeFetch(404).fetch, fakeLocalStorage({ [SESSION_KEY_STORAGE]: 'key-9' }));
  await assert.rejects(ApiClient.deletePortfolio(1), (error) => error.status === 404 && /Not found/.test(error.message));
});

test("the user's data comes in one call, and only known collections are asked for", async () => {
  const user = { id: 4, name: 'Ana', mainCurrency: 'CHF' };
  const { fetch, calls } = fakeFetch(200, { user, collections: { accounts: [{ id: 1 }], 'asset-history': [{ id: 2 }] } });
  const ApiClient = loadClient(fetch, fakeLocalStorage({ [SESSION_KEY_STORAGE]: 'key-10' }));
  assert.deepStrictEqual(await ApiClient.loadData(['accounts', 'asset-history']), { user, accounts: [{ id: 1 }], assetHistory: [{ id: 2 }] });
  assert.strictEqual(calls[0].url, 'https://libertyfinance.runasp.net/data?collections=accounts,asset-history');
  assert.strictEqual(calls[0].options.headers.Authorization, 'Bearer key-10');
  await assert.rejects(ApiClient.loadData(['accounts', '../auth/me']), /Unknown data/);
  assert.strictEqual(calls.length, 1);
  await ApiClient.loadAllData();
  assert.strictEqual(calls[1].url, 'https://libertyfinance.runasp.net/data?collections=custodians,portfolios,accounts,transactions,assets,asset-history,loans,incomes,expenses,debts,goals');
});

test('incomes and expenses: create, update and delete send only the stored fields', async () => {
  const { fetch, calls } = fakeFetch(200, { id: 3 });
  const ApiClient = loadClient(fetch, fakeLocalStorage({ [SESSION_KEY_STORAGE]: 'key-11' }));
  const income = { id: 99, month: '2026-12', date: '2026-12-25', source: 'Salary', amount: 8000, currency: 'CHF', notes: 'December', createdAt: 'ignored' };
  const expense = { year: 2026, description: 'Rent', amount: 2000, currency: 'CHF', frequency: 'monthly', paymentMonth: 3 };

  await ApiClient.createIncome(income);
  await ApiClient.updateIncome(3, { ...income, date: '' });
  await ApiClient.deleteIncome(3);
  await ApiClient.createExpense(expense);
  await ApiClient.updateExpense(5, { ...expense, frequency: 'yearly', notes: undefined });
  await ApiClient.deleteExpense(5);
  await ApiClient.createExpense({ ...expense, frequency: 'once', paymentMonth: 9 });

  const base = 'https://libertyfinance.runasp.net/';
  assert.deepStrictEqual(
    calls.map((call) => call.options.method + ' ' + call.url),
    ['POST ' + base + 'incomes', 'PUT ' + base + 'incomes/3', 'DELETE ' + base + 'incomes/3', 'POST ' + base + 'expenses', 'PUT ' + base + 'expenses/5', 'DELETE ' + base + 'expenses/5', 'POST ' + base + 'expenses']
  );
  assert.deepStrictEqual(JSON.parse(calls[0].options.body), { month: '2026-12', date: '2026-12-25', source: 'Salary', amount: 8000, currency: 'CHF', notes: 'December' });
  assert.strictEqual(JSON.parse(calls[1].options.body).date, null, 'no date: null');
  assert.strictEqual(calls[2].options.body, undefined);
  assert.deepStrictEqual(JSON.parse(calls[3].options.body), { year: 2026, description: 'Rent', amount: 2000, currency: 'CHF', frequency: 'monthly', paymentMonth: null, notes: '' }, 'no payment month for monthly ones');
  assert.deepStrictEqual(JSON.parse(calls[4].options.body), { year: 2026, description: 'Rent', amount: 2000, currency: 'CHF', frequency: 'yearly', paymentMonth: 3, notes: '' });
  assert.strictEqual(JSON.parse(calls[6].options.body).paymentMonth, 9, 'a one-off expense keeps its month');
  for (const call of calls) assert.strictEqual(call.options.headers.Authorization, 'Bearer key-11');
});

test('portfolios, custodians and accounts: create, update and delete send only the stored fields', async () => {
  const { fetch, calls } = fakeFetch(200, { id: 3 });
  const ApiClient = loadClient(fetch, fakeLocalStorage({ [SESSION_KEY_STORAGE]: 'key-13' }));
  const account = {
    id: 99,
    portfolioId: 2,
    custodianId: 5,
    name: 'Broker',
    type: 'Investment Account',
    currency: 'USD',
    metalType: 'Gold',
    openingDate: '2026-01-01',
    openingValue: 1000,
    openingCostBasis: 800,
    trackPerformance: true,
    valueOnly: false,
    includeInNetWorth: true,
    includeInLiquidNetWorth: false,
    notes: 'Main broker',
    createdAt: 'ignored',
  };

  await ApiClient.createPortfolio({ name: 'Growth', description: undefined, id: 7 });
  await ApiClient.updatePortfolio(7, { name: 'Growth', description: 'Long term' });
  await ApiClient.deletePortfolio(7);
  await ApiClient.createCustodian({ name: 'Bank' });
  await ApiClient.createAccount(account);
  await ApiClient.updateAccount(9, { ...account, type: 'Precious Metal', custodianId: '', openingQuantity: 31.1, disabledOn: '2026-12-18' });
  await ApiClient.deleteAccount(9);

  const base = 'https://libertyfinance.runasp.net/';
  assert.deepStrictEqual(
    calls.map((call) => call.options.method + ' ' + call.url),
    ['POST ' + base + 'portfolios', 'PUT ' + base + 'portfolios/7', 'DELETE ' + base + 'portfolios/7', 'POST ' + base + 'custodians', 'POST ' + base + 'accounts', 'PUT ' + base + 'accounts/9', 'DELETE ' + base + 'accounts/9'],
  );
  assert.deepStrictEqual(JSON.parse(calls[0].options.body), { name: 'Growth', description: '' });
  assert.deepStrictEqual(JSON.parse(calls[3].options.body), { name: 'Bank', notes: '' });
  assert.deepStrictEqual(JSON.parse(calls[4].options.body), {
    portfolioId: 2,
    custodianId: 5,
    name: 'Broker',
    type: 'Investment Account',
    currency: 'USD',
    metalType: null,
    openingDate: '2026-01-01',
    openingValue: 1000,
    openingCostBasis: 800,
    openingQuantity: null,
    trackPerformance: true,
    valueOnly: false,
    automaticValues: false,
    includeInNetWorth: true,
    includeInLiquidNetWorth: false,
    notes: 'Main broker',
    disabledOn: null,
  }, 'a metal type only for metal accounts');
  const metal = JSON.parse(calls[5].options.body);
  assert.strictEqual(metal.metalType, 'Gold');
  assert.strictEqual(metal.custodianId, null, 'no custodian: null');
  assert.strictEqual(metal.openingQuantity, 31.1);
  assert.strictEqual(metal.disabledOn, '2026-12-18');
  for (const call of calls) assert.strictEqual(call.options.headers.Authorization, 'Bearer key-13');
});

test('an income or expense id cannot change the path it is sent to', async () => {
  const { fetch, calls } = fakeFetch(204);
  const ApiClient = loadClient(fetch, fakeLocalStorage({ [SESSION_KEY_STORAGE]: 'key-12' }));
  await ApiClient.deleteExpense('5/../../../auth/logout');
  assert.strictEqual(calls[0].url, 'https://libertyfinance.runasp.net/expenses/5%2F..%2F..%2F..%2Fauth%2Flogout');
});

test('debts, goals and custodians: create, update and delete send only the stored fields', async () => {
  const { fetch, calls } = fakeFetch(200, {});
  const ApiClient = loadClient(fetch, fakeLocalStorage({ [SESSION_KEY_STORAGE]: 'key-9' }));

  await ApiClient.createDebt({ description: 'Car loan', direction: 'owe', amount: 1200, currency: 'CHF', date: '2026-12-01', id: 5, createdAt: 'ignored' });
  await ApiClient.updateDebt(5, { description: 'Lunch', person: 'Ana', direction: 'owed', amount: 20, currency: 'EUR', date: '2026-12-02', notes: 'Friday' });
  await ApiClient.deleteDebt(5);
  await ApiClient.createGoal({ name: 'House', target: 50000, priority: 1, allocations: [{ accountId: 4, sharePercent: 50, accountName: 'ignored' }], id: 8 });
  await ApiClient.updateGoal(8, { name: 'House', target: 60000, priority: 2 });
  await ApiClient.deleteGoal(8);
  await ApiClient.updateCustodian(2, { name: 'UBS', id: 2 });
  await ApiClient.deleteCustodian(2);

  assert.deepStrictEqual(
    calls.map((call) => call.options.method + ' ' + call.url.replace('https://libertyfinance.runasp.net', '')),
    [
      'POST /debts',
      'PUT /debts/5',
      'DELETE /debts/5',
      'POST /goals',
      'PUT /goals/8',
      'DELETE /goals/8',
      'PUT /custodians/2',
      'DELETE /custodians/2',
    ],
  );
  assert.deepStrictEqual(JSON.parse(calls[0].options.body), { description: 'Car loan', person: '', direction: 'owe', amount: 1200, currency: 'CHF', date: '2026-12-01', notes: '' });
  assert.deepStrictEqual(JSON.parse(calls[1].options.body), { description: 'Lunch', person: 'Ana', direction: 'owed', amount: 20, currency: 'EUR', date: '2026-12-02', notes: 'Friday' });
  assert.deepStrictEqual(JSON.parse(calls[3].options.body), { name: 'House', target: 50000, priority: 1, allocations: [{ accountId: 4, sharePercent: 50 }] });
  assert.deepStrictEqual(JSON.parse(calls[4].options.body), { name: 'House', target: 60000, priority: 2, allocations: [] });
  assert.deepStrictEqual(JSON.parse(calls[6].options.body), { name: 'UBS', notes: '' });
});

test('transactions: create, update and delete send only the stored fields', async () => {
  const { fetch, calls } = fakeFetch(200, {});
  const ApiClient = loadClient(fetch, fakeLocalStorage({ [SESSION_KEY_STORAGE]: 'key-14' }));

  await ApiClient.createTransaction({ accountId: 4, type: 'withdrawal', date: '2026-12-01', amount: -50, id: 9, createdAt: 'ignored' });
  await ApiClient.updateTransaction(9, { accountId: 4, type: 'buy', date: '2026-12-02', amount: 1005, symbol: 'AAPL', quantity: 4, unitPrice: 250, fee: 5, notes: 'First' });
  await ApiClient.deleteTransaction(9);

  assert.deepStrictEqual(
    calls.map((call) => call.options.method + ' ' + call.url.replace('https://libertyfinance.runasp.net', '')),
    ['POST /transactions', 'PUT /transactions/9', 'DELETE /transactions/9'],
  );
  assert.deepStrictEqual(JSON.parse(calls[0].options.body), { accountId: 4, type: 'withdrawal', date: '2026-12-01', amount: -50, symbol: null, quantity: null, unitPrice: null, fee: null, notes: '' });
  assert.deepStrictEqual(JSON.parse(calls[1].options.body), { accountId: 4, type: 'buy', date: '2026-12-02', amount: 1005, symbol: 'AAPL', quantity: 4, unitPrice: 250, fee: 5, notes: 'First' });
});

test('assets and their history: create, update and delete send only the stored fields', async () => {
  const { fetch, calls } = fakeFetch(200, {});
  const ApiClient = loadClient(fetch, fakeLocalStorage({ [SESSION_KEY_STORAGE]: 'key-15' }));
  const asset = { accountId: 4, name: 'Flat', currency: 'CHF', purchaseDate: '2020-01-01', purchaseValue: 800000, depreciationPercent: 0, ownershipPercent: 50 };
  const entry = { assetId: 9, kind: 'mortgage', loanId: 3, date: '2026-12-01', amount: 500000 };

  await ApiClient.createAsset(asset);
  await ApiClient.updateAsset(9, { ...asset, id: 9, mortgageAtPurchase: 0, saleDate: '2026-12-02', saleValue: 0, createdAt: 'ignored' });
  await ApiClient.deleteAsset(9);
  await ApiClient.createAssetHistory(entry);
  await ApiClient.updateAssetHistory(7, { ...entry, id: 7, createdAt: 'ignored' });
  await ApiClient.deleteAssetHistory(7);

  assert.deepStrictEqual(
    calls.map((call) => call.options.method + ' ' + call.url.replace('https://libertyfinance.runasp.net', '')),
    ['POST /assets', 'PUT /assets/9', 'DELETE /assets/9', 'POST /asset-history', 'PUT /asset-history/7', 'DELETE /asset-history/7'],
  );
  assert.deepStrictEqual(JSON.parse(calls[0].options.body), { ...asset, mortgageAtPurchase: null, buyingCosts: null, saleDate: null, saleValue: null });
  assert.deepStrictEqual(JSON.parse(calls[1].options.body), { ...asset, mortgageAtPurchase: 0, buyingCosts: null, saleDate: '2026-12-02', saleValue: 0 });
  assert.deepStrictEqual(JSON.parse(calls[4].options.body), entry);
});

test('loans: create, update and delete; the rate and the payment only for one that goes down', async () => {
  const { fetch, calls } = fakeFetch(200, {});
  const ApiClient = loadClient(fetch, fakeLocalStorage({ [SESSION_KEY_STORAGE]: 'key-15' }));
  const loan = { assetId: 9, name: 'Fixed', goesDown: true, ratePercent: 0, monthlyPayment: 900 };

  await ApiClient.createLoan(loan);
  await ApiClient.updateLoan(3, { ...loan, id: 3, goesDown: false, createdAt: 'ignored' });
  await ApiClient.deleteLoan(3);

  assert.deepStrictEqual(calls.map((call) => call.options.method + ' ' + call.url.replace('https://libertyfinance.runasp.net', '')), ['POST /loans', 'PUT /loans/3', 'DELETE /loans/3']);
  assert.deepStrictEqual(JSON.parse(calls[0].options.body), loan);
  assert.deepStrictEqual(JSON.parse(calls[1].options.body), { ...loan, goesDown: false, ratePercent: null, monthlyPayment: null });
});
