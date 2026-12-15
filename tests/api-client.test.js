// LibertyFinance API client: js/api-client.js
const { loadScripts, test, assert } = require('./helpers');

const localPage = { origin: 'http://localhost:8765', hostname: 'localhost' };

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

function loadClient(fetch, pageLocation = localPage) {
  return loadScripts(['js/api-client.js'], ['ApiClient'], { location: pageLocation, fetch }).ApiClient;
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

test('login posts JSON with the session cookie and returns the user', async () => {
  const user = { id: 1, name: 'Test', email: 'test@example.com', username: 'test' };
  const { fetch, calls } = fakeFetch(200, user);
  const ApiClient = loadClient(fetch);

  assert.deepStrictEqual(await ApiClient.login('test', 'a long password'), user);
  assert.strictEqual(calls[0].url, 'http://localhost:5234/auth/login');
  assert.strictEqual(calls[0].options.method, 'POST');
  assert.strictEqual(calls[0].options.credentials, 'include');
  assert.strictEqual(calls[0].options.headers['Content-Type'], 'application/json');
  assert.deepStrictEqual(JSON.parse(calls[0].options.body), { login: 'test', password: 'a long password' });
});

test('register sends only the four account fields', async () => {
  const { fetch, calls } = fakeFetch(201, { id: 2 });
  const ApiClient = loadClient(fetch);

  await ApiClient.register({ name: 'N', email: 'e@example.com', username: 'u_1', password: 'p'.repeat(12), extra: 'dropped' });
  assert.deepStrictEqual(Object.keys(JSON.parse(calls[0].options.body)), ['name', 'email', 'username', 'password']);
});

test('logout answered with 204 and no body resolves to null', async () => {
  const ApiClient = loadClient(fakeFetch(204).fetch);
  assert.strictEqual(await ApiClient.logout(), null);
});

test('currentUser is null without a session', async () => {
  const ApiClient = loadClient(fakeFetch(401).fetch);
  assert.strictEqual(await ApiClient.currentUser(), null);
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
  const ApiClient = loadClient(async () => {
    throw new TypeError('Failed to fetch');
  });
  await assert.rejects(ApiClient.currentUser(), (error) => error.status === 0 && /Cannot reach the server/.test(error.message));
});
