// LibertyFinance API client: max/js/api-client.js (Max)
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
  return loadScripts(['max/js/api-client.js'], ['ApiClient'], { location: pageLocation, fetch, localStorage: storage }).ApiClient;
}

test('a page on localhost talks to the API running locally', () => {
  const ApiClient = loadClient(fakeFetch(200).fetch);
  assert.strictEqual(ApiClient.resolveBaseUrl({ origin: 'http://localhost:8765', hostname: 'localhost' }), 'http://localhost:5234');
  assert.strictEqual(ApiClient.resolveBaseUrl({ origin: 'http://127.0.0.1:8765', hostname: '127.0.0.1' }), 'http://127.0.0.1:5234');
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
  assert.strictEqual(calls[0].url, 'http://localhost:5234/auth/login');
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
  assert.strictEqual(calls[0].url, 'http://localhost:5234/auth/me');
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
  assert.strictEqual(calls[0].url, 'http://localhost:5234/auth/logout');
  assert.strictEqual(calls[0].options.headers.Authorization, 'Bearer key-1');
  assert.strictEqual(SESSION_KEY_STORAGE in storage.items, false);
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

test('profiles: list, create, update and delete call /profiles with the session key', async () => {
  const profile = { id: 7, name: 'Personal', mainCurrency: 'CHF', createdAt: '2026-12-17T10:00:00Z', updatedAt: '2026-12-17T10:00:00Z' };
  const { fetch, calls } = fakeFetch(200, profile);
  const ApiClient = loadClient(fetch, fakeLocalStorage({ [SESSION_KEY_STORAGE]: 'key-7' }));

  await ApiClient.listProfiles();
  await ApiClient.createProfile({ name: 'Personal', mainCurrency: 'CHF', id: 99, createdAt: 'ignored' });
  await ApiClient.updateProfile(7, { name: 'Family', mainCurrency: 'EUR' });
  await ApiClient.deleteProfile(7);

  assert.deepStrictEqual(
    calls.map((call) => call.options.method + ' ' + call.url),
    ['GET http://localhost:5234/profiles', 'POST http://localhost:5234/profiles', 'PUT http://localhost:5234/profiles/7', 'DELETE http://localhost:5234/profiles/7']
  );
  assert.deepStrictEqual(JSON.parse(calls[1].options.body), { name: 'Personal', mainCurrency: 'CHF' });
  assert.deepStrictEqual(JSON.parse(calls[2].options.body), { name: 'Family', mainCurrency: 'EUR' });
  assert.strictEqual(calls[3].options.body, undefined);
  for (const call of calls) assert.strictEqual(call.options.headers.Authorization, 'Bearer key-7');
});

test('a profile id cannot change the path it is sent to', async () => {
  const { fetch, calls } = fakeFetch(204);
  const ApiClient = loadClient(fetch, fakeLocalStorage({ [SESSION_KEY_STORAGE]: 'key-8' }));
  await ApiClient.deleteProfile('7/../../auth/logout');
  assert.strictEqual(calls[0].url, 'http://localhost:5234/profiles/7%2F..%2F..%2Fauth%2Flogout');
});

test('a missing profile gets a readable message', async () => {
  const ApiClient = loadClient(fakeFetch(404).fetch, fakeLocalStorage({ [SESSION_KEY_STORAGE]: 'key-9' }));
  await assert.rejects(ApiClient.deleteProfile(1), (error) => error.status === 404 && /Not found/.test(error.message));
});

test("a profile's data is read per collection, and only known collections are asked for", async () => {
  const { fetch, calls } = fakeFetch(200, []);
  const ApiClient = loadClient(fetch, fakeLocalStorage({ [SESSION_KEY_STORAGE]: 'key-10' }));
  assert.deepStrictEqual(await ApiClient.listProfileData(4, 'asset-history'), []);
  assert.strictEqual(calls[0].url, 'http://localhost:5234/profiles/4/asset-history');
  assert.strictEqual(calls[0].options.headers.Authorization, 'Bearer key-10');
  await assert.rejects(ApiClient.listProfileData(4, '../auth/me'), /Unknown profile data/);
  assert.strictEqual(calls.length, 1);
});
