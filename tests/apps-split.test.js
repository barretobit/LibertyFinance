// The split between Max (v2, the files at the repository root) and Luc (v1, luc/). Each app must
// load only its own files, so a change in one can never break the other.
const fs = require('fs');
const path = require('path');
const { loadScripts, test, assert } = require('./helpers');

const repositoryRoot = path.join(__dirname, '..');
const lucFolder = path.join(repositoryRoot, 'luc');

function read(relativePath) {
  return fs.readFileSync(path.join(repositoryRoot, relativePath), 'utf8');
}

function filesIn(relativeFolder, extension) {
  return fs
    .readdirSync(path.join(repositoryRoot, relativeFolder))
    .filter((file) => file.endsWith(extension))
    .map((file) => (relativeFolder === '.' ? file : relativeFolder + '/' + file));
}

// The files a page loads: <script src> and <link href> (stylesheets, icons, manifest).
// Plain <a href> links are navigation, not loaded files.
function loadedFiles(html) {
  const addresses = [];
  for (const match of html.matchAll(/<script\b[^>]*\bsrc="([^"]+)"/g)) addresses.push(match[1]);
  for (const match of html.matchAll(/<link\b[^>]*\bhref="([^"]+)"/g)) addresses.push(match[1]);
  return addresses.filter((address) => !/^https?:\/\//.test(address)).map((address) => address.split('?')[0]);
}

function loadServiceWorker() {
  const fakeSelf = { addEventListener: () => {} };
  return loadScripts(['sw.js'], ['CACHE_PREFIX', 'CACHE', 'FILES'], { self: fakeSelf, caches: {}, location: {} });
}

const maxPages = filesIn('.', '.html').filter((file) => file !== '404.html');

test('Max has its landing page, its sign in page, its dashboard, its incomes, expenses and portfolios pages', () => {
  assert.ok(maxPages.includes('index.html'), 'no index.html');
  assert.ok(maxPages.includes('sign-in.html'), 'no sign-in.html');
  assert.ok(maxPages.includes('dashboard.html'), 'no dashboard.html');
  assert.ok(maxPages.includes('incomes.html'), 'no incomes.html');
  assert.ok(maxPages.includes('expenses.html'), 'no expenses.html');
  assert.ok(maxPages.includes('portfolios.html'), 'no portfolios.html');
  assert.ok(maxPages.includes('goals.html'), 'no goals.html');
  assert.ok(maxPages.includes('debts.html'), 'no debts.html');
  assert.ok(maxPages.includes('settings.html'), 'no settings.html');
  assert.ok(maxPages.includes('wall-street.html'), 'no wall-street.html');
});

// Users know one app, Liberty Finance: Max and Luc are names for us. "Max" alone is a period.
test('no page and no message calls the app Max or Luc', () => {
  const withoutPeriods = (text) => text.replace(/>Max<|'Max'/g, '');
  for (const page of maxPages) {
    const shown = withoutPeriods(read(page).replace(/<!--[\s\S]*?-->/g, ''));
    assert.doesNotMatch(shown, /\b(Max|Luc)\b/, page);
  }
  for (const script of filesIn('js', '.js')) {
    const code = withoutPeriods(read(script).replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, ''));
    assert.doesNotMatch(code, /\b(Max|Luc)\b/, script);
  }
});

test('only the Max sign in page offers installing', () => {
  for (const page of maxPages) {
    const offersInstalling = read(page).includes('id="install-button"');
    assert.strictEqual(offersInstalling, page === 'sign-in.html', page + (offersInstalling ? ' offers installing' : ' has no install button'));
  }
});

test('every file a Max page loads exists, and none is from luc/', () => {
  for (const page of maxPages) {
    const files = loadedFiles(read(page));
    assert.ok(files.length >= 5, 'expected ' + page + ' to load its scripts, styles, icons and manifest');
    for (const file of files) {
      const fullPath = path.resolve(repositoryRoot, file);
      assert.ok(fullPath.startsWith(repositoryRoot + path.sep), page + ' loads ' + file + ', which is outside the site');
      assert.ok(!fullPath.startsWith(lucFolder + path.sep), page + ' loads ' + file + ', which is a file of Luc');
      assert.ok(fs.existsSync(fullPath), page + ' loads ' + file + ', which does not exist');
    }
  }
});

test('the fonts of css/app.css are asked for early, and none comes from another site', () => {
  const fonts = [...read('css/app.css').matchAll(/url\("\.\.\/(fonts\/[^"]+)"\)/g)].map((match) => match[1]);
  assert.strictEqual(fonts.length, 2);
  // Whether a page needs them depends on the look.
  for (const font of fonts) {
    assert.ok(read('js/preferences.js').includes("'" + font + "'"), 'js/preferences.js does not know ' + font);
  }
  for (const page of maxPages) {
    const html = read(page);
    assert.ok(!/fonts\.(googleapis|gstatic)\.com/.test(html), page + ' loads a font from Google');
  }
});

test("Luc's pages load only files of luc/, which exist", () => {
  for (const page of filesIn('luc', '.html')) {
    for (const file of loadedFiles(read(page))) {
      const fullPath = path.resolve(lucFolder, file);
      assert.ok(fullPath.startsWith(lucFolder + path.sep), page + ' loads ' + file + ', which is outside luc/');
      assert.ok(fs.existsSync(fullPath), page + ' loads ' + file + ', which does not exist');
    }
  }
});

test("Luc's pages lead back to Luc's landing page (luc.html), which luc/ opens too", () => {
  const lucFiles = [...filesIn('luc', '.html').filter((file) => file !== 'luc/index.html'), ...filesIn('luc/js', '.js'), ...filesIn('luc/game', '.js')];
  for (const file of lucFiles) assert.ok(!read(file).includes('index.html'), file + ' links to index.html');
  assert.ok(read('luc/index.html').includes('url=luc.html'));
});

test('no page of Max links to Luc', () => {
  for (const page of maxPages) {
    const links = [...read(page).matchAll(/\bhref="((?:\.\.\/|luc)[^"]*)"/g)].map((match) => match[1]);
    assert.deepStrictEqual(links, [], page);
  }
});

// Runs the script of 404.html: where an address without a file is sent, or null (page not found).
async function movedTo(address) {
  const { hostname, pathname, search, hash } = new URL(address);
  let target = null;
  const elements = {};
  const document = { getElementById: (id) => (elements[id] = elements[id] || {}) };
  const location = { hostname, pathname, search, hash, replace: (newAddress) => (target = newAddress) };
  const script = read('404.html').match(/<script>([\s\S]*?)<\/script>/)[1];
  new Function('location', 'document', 'navigator', script)(location, document, {});
  await new Promise((resolve) => setTimeout(resolve, 0));
  if (target === null) assert.strictEqual(elements['not-found'].hidden, false, 'no message for ' + address);
  return target;
}

test('addresses from before Max moved to the root lead to the new ones', async () => {
  const site = 'https://barretobit.github.io/LibertyFinance/';
  assert.strictEqual(await movedTo(site + 'max/'), '/LibertyFinance/');
  assert.strictEqual(await movedTo(site + 'max'), '/LibertyFinance/');
  assert.strictEqual(await movedTo(site + 'max/dashboard.html?year=2026#cards'), '/LibertyFinance/dashboard.html?year=2026#cards');
  assert.strictEqual(await movedTo(site + 'luc.html'), '/LibertyFinance/luc/luc.html');
  assert.strictEqual(await movedTo(site + 'app.html?file=me.json#incomes'), '/LibertyFinance/luc/app.html?file=me.json#incomes');
  assert.strictEqual(await movedTo('http://localhost:8765/max/home.html'), '/dashboard.html');
  assert.strictEqual(await movedTo('https://libertyfinance.ch/home.html'), '/dashboard.html');
  assert.strictEqual(await movedTo('http://localhost:8765/luc.html'), '/luc/luc.html');
  assert.strictEqual(await movedTo(site + 'status.html'), '/LibertyFinance/mgmt.html#randata');
  assert.strictEqual(await movedTo(site + 'randata.html'), '/LibertyFinance/mgmt.html#randata');
  assert.strictEqual(await movedTo('https://libertyfinance.ch/luc/randata.html'), '/mgmt.html#randata');
  assert.strictEqual(await movedTo('https://libertyfinance.ch/stats.html'), '/mgmt.html#stats');
  assert.strictEqual(await movedTo('https://libertyfinance.ch/max/stats.html'), '/mgmt.html#stats');
  assert.strictEqual(await movedTo(site + 'nothing.html'), null);
  assert.strictEqual(await movedTo(site + 'luc/nothing.html'), null);
});

test("Max's service worker keeps a copy of every file Max loads, and only files that exist", () => {
  const { FILES } = loadServiceWorker();
  for (const file of FILES) {
    const fullPath = path.join(repositoryRoot, file === './' ? 'index.html' : file);
    assert.ok(fs.existsSync(fullPath), 'sw.js lists ' + file + ', which does not exist');
  }
  for (const page of maxPages) {
    assert.ok(FILES.includes(page), 'sw.js does not list ' + page);
    for (const file of loadedFiles(read(page))) assert.ok(FILES.includes(file), 'sw.js does not list ' + file + ' (loaded by ' + page + ')');
  }
});

test("Max's service worker cache is named so that it only ever deletes its own old caches", () => {
  const { CACHE_PREFIX, CACHE } = loadServiceWorker();
  assert.strictEqual(CACHE_PREFIX, 'liberty-finance-max-');
  assert.ok(CACHE.startsWith(CACHE_PREFIX));
  assert.ok(read('sw.js').includes('name.startsWith(CACHE_PREFIX)'), 'activate must delete only caches named with CACHE_PREFIX');
});

test("Max's manifest is for the folder it is in, and its icons exist", () => {
  const manifest = JSON.parse(read('manifest.json'));
  assert.strictEqual(manifest.id, './', 'another id would be another app for who installed it');
  assert.strictEqual(manifest.start_url, 'sign-in.html');
  assert.strictEqual(manifest.scope, './');
  assert.strictEqual(manifest.display, 'standalone');
  const sizes = new Set();
  for (const icon of manifest.icons) {
    assert.ok(fs.existsSync(path.join(repositoryRoot, icon.src)), icon.src + ' does not exist');
    sizes.add(icon.sizes);
  }
  assert.ok(sizes.has('192x192') && sizes.has('512x512'), 'installing needs 192px and 512px icons');
  assert.ok(manifest.icons.some((icon) => icon.purpose === 'maskable'), 'Android needs a maskable icon');
});

test('each app has its own changelog whose first line names its version', () => {
  assert.match(read('luc/version.txt').trim().split(/\r?\n/)[0], /^v1\./);
  assert.match(read('version.txt').trim().split(/\r?\n/)[0], /^v2\./);
});
