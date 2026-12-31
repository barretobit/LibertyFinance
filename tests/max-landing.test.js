// The landing page (index.html): who sees it, and what search engines and visit counts get.
const fs = require('fs');
const path = require('path');
const { loadScripts, test, assert } = require('./helpers');

const repositoryRoot = path.join(__dirname, '..');
const SITE = 'https://libertyfinance.ch/';
const read = (file) => fs.readFileSync(path.join(repositoryRoot, file), 'utf8');
const pages = fs.readdirSync(repositoryRoot).filter((file) => file.endsWith('.html'));

// Runs the script in the page's head: where the visitor is sent, or null (the page shows).
function sentTo({ stored = {}, blockedStorage = false, installedApp = false, hash = '' } = {}) {
  let target = null;
  const localStorage = {
    getItem: (key) => {
      if (blockedStorage) throw new Error('blocked');
      return stored[key] ?? null;
    },
  };
  const document = { documentElement: { hidden: false } };
  const script = read('index.html').match(/<script>([\s\S]*?)<\/script>/)[1];
  new Function('localStorage', 'navigator', 'window', 'location', 'document', script)(
    localStorage, {}, { matchMedia: () => ({ matches: installedApp }) }, { hash, replace: (address) => (target = address) }, document,
  );
  assert.strictEqual(document.documentElement.hidden, target !== null, 'hidden only on the way to another page');
  return target;
}

// The session as js/api-client.js really keeps it, so both always use the same key.
async function storedSession() {
  const stored = {};
  const localStorage = { getItem: (key) => stored[key] ?? null, setItem: (key, value) => (stored[key] = value), removeItem: (key) => delete stored[key] };
  const { ApiClient } = loadScripts(['js/api-client.js'], ['ApiClient'], {
    localStorage, sessionStorage: localStorage, location: { origin: SITE },
    fetch: async () => ({ ok: true, status: 200, headers: { get: () => 'application/json' }, json: async () => ({ token: 'key', user: {} }) }),
  });
  await ApiClient.login('somebody', 'password');
  assert.ok(ApiClient.hasSession());
  return stored;
}

test('landing page: a new visitor sees it, whoever is signed in or has the app does not', async () => {
  assert.strictEqual(sentTo(), null);
  assert.strictEqual(sentTo({ blockedStorage: true }), null);
  assert.strictEqual(sentTo({ stored: await storedSession() }), 'sign-in.html');
  assert.strictEqual(sentTo({ installedApp: true }), 'sign-in.html');
  assert.strictEqual(sentTo({ hash: '#register' }), 'sign-in.html#register');
});

test('landing page: only this page counts its visits with GoatCounter', () => {
  const scripts = fs.readdirSync(path.join(repositoryRoot, 'js')).filter((file) => file.endsWith('.js')).map((file) => 'js/' + file);
  const counting = [...pages, ...scripts].filter((file) => /goatcounter\.(js|com)|zgo\.at/i.test(read(file)));
  assert.deepStrictEqual(counting, ['js/goatcounter.js', 'js/landing.js']);
  assert.ok(!read('js/landing.js').includes("src = 'http"), 'no script of another site');
  assert.deepStrictEqual(pages.filter((page) => read(page).includes('js/landing.js')), ['index.html']);
});

test('search engines: the landing page, the sign in page and the legal pages, no page of the app', () => {
  const listed = [...read('sitemap.xml').matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1]);
  assert.deepStrictEqual(listed, [SITE, SITE + 'sign-in.html', SITE + 'disclaimer.html', SITE + 'privacy.html', SITE + 'terms.html']);
  assert.ok(read('robots.txt').includes('Sitemap: ' + SITE + 'sitemap.xml'));
  for (const page of pages) {
    const isPublic = ['index.html', 'sign-in.html', 'disclaimer.html', 'privacy.html', 'terms.html'].includes(page);
    assert.strictEqual(read(page).includes('<meta name="robots" content="noindex" />'), !isPublic, page);
    if (isPublic) assert.ok(read(page).includes('<link rel="canonical" href="' + SITE + (page === 'index.html' ? '' : page) + '" />'), page);
  }
});

test('landing page: what it says about itself to search engines can be read, and its files exist', () => {
  const html = read('index.html');
  JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
  const addresses = [...(html + read('llms.txt')).matchAll(/https:\/\/libertyfinance\.ch\/([\w./-]+\.\w+)/g)].map((match) => match[1]);
  assert.ok(addresses.includes('icons/social.png'));
  for (const file of addresses) assert.ok(fs.existsSync(path.join(repositoryRoot, file)), file + ' does not exist');
});

test('the disclaimer, the privacy policy and the terms: linked from the landing page and where somebody creates an account', () => {
  for (const address of ['disclaimer.html', 'privacy.html', 'privacy.html#cookies', 'terms.html']) assert.ok(read('index.html').includes('href="' + address + '"'), address);
  assert.ok(read('privacy.html').includes('id="cookies"'));
  const form = read('sign-in.html').match(/<form id="form-register"[\s\S]*?<\/form>/)[0];
  assert.match(form, /By creating an account you accept the <a href="terms\.html"[^>]*>[^<]*<\/a> and the <a href="disclaimer\.html"/);
  assert.ok(form.includes('href="privacy.html"'));
});

test('without a session, every page of the app leads to the sign in page', () => {
  for (const file of fs.readdirSync(path.join(repositoryRoot, 'js')).filter((name) => name.endsWith('.js'))) {
    const code = read('js/' + file);
    assert.doesNotMatch(code, /SIGN_IN_PAGE = '(?!sign-in\.html')|location\.replace\('\.\/'\)/, file);
  }
});
