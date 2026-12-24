// The split between Luc (v1, the files at the repository root) and Max (v2, max/), and the
// app chooser (index.html). Each app must load only its own files, so a change in one can
// never break the other.
const fs = require('fs');
const path = require('path');
const { loadScripts, test, assert } = require('./helpers');

const repositoryRoot = path.join(__dirname, '..');
const maxFolder = path.join(repositoryRoot, 'max');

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
  return loadScripts(['max/sw.js'], ['CACHE_PREFIX', 'CACHE', 'FILES'], { self: fakeSelf, caches: {}, location: {} });
}

const maxPages = filesIn('max', '.html');

test('Max has its sign in page, its home page, its dashboard, its incomes, expenses and portfolios pages', () => {
  assert.ok(maxPages.includes('max/index.html'), 'no max/index.html');
  assert.ok(maxPages.includes('max/home.html'), 'no max/home.html');
  assert.ok(maxPages.includes('max/dashboard.html'), 'no max/dashboard.html');
  assert.ok(maxPages.includes('max/incomes.html'), 'no max/incomes.html');
  assert.ok(maxPages.includes('max/expenses.html'), 'no max/expenses.html');
  assert.ok(maxPages.includes('max/portfolios.html'), 'no max/portfolios.html');
  assert.ok(maxPages.includes('max/goals.html'), 'no max/goals.html');
  assert.ok(maxPages.includes('max/debts.html'), 'no max/debts.html');
  assert.ok(maxPages.includes('max/settings.html'), 'no max/settings.html');
  assert.ok(maxPages.includes('max/wall-street.html'), 'no max/wall-street.html');
});

test('only the Max sign in page offers installing', () => {
  for (const page of maxPages) {
    const offersInstalling = read(page).includes('id="install-button"');
    assert.strictEqual(offersInstalling, page === 'max/index.html', page + (offersInstalling ? ' offers installing' : ' has no install button'));
  }
});

test('every file a Max page loads is inside max/ and exists', () => {
  for (const page of maxPages) {
    const files = loadedFiles(read(page));
    assert.ok(files.length >= 5, 'expected ' + page + ' to load its scripts, styles, icons and manifest');
    for (const file of files) {
      const fullPath = path.resolve(maxFolder, file);
      assert.ok(fullPath.startsWith(maxFolder + path.sep), page + ' loads ' + file + ', which is outside max/');
      assert.ok(fs.existsSync(fullPath), page + ' loads ' + file + ', which does not exist');
    }
  }
});

test('the fonts of css/app.css are asked for early, and none comes from another site', () => {
  const fonts = [...read('max/css/app.css').matchAll(/url\("\.\.\/(fonts\/[^"]+)"\)/g)].map((match) => match[1]);
  assert.strictEqual(fonts.length, 2);
  // Whether a page needs them depends on the look.
  for (const font of fonts) {
    assert.ok(read('max/js/preferences.js').includes("'" + font + "'"), 'js/preferences.js does not know ' + font);
  }
  for (const page of maxPages) {
    const html = read(page);
    assert.ok(!/fonts\.(googleapis|gstatic)\.com/.test(html), page + ' loads a font from Google');
  }
});

test("Luc's pages load nothing from max/", () => {
  const lucPages = filesIn('.', '.html').filter((file) => file !== 'index.html');
  for (const page of lucPages) {
    for (const file of loadedFiles(read(page))) assert.ok(!/(^|\/)max\//.test(file), page + ' loads ' + file);
  }
});

test("Luc's pages lead back to Luc's landing page (luc.html), not to the app chooser", () => {
  const lucFiles = [...filesIn('.', '.html').filter((file) => file !== 'index.html' && file !== 'luc.html'), ...filesIn('js', '.js'), ...filesIn('game', '.js')];
  for (const file of lucFiles) assert.ok(!read(file).includes('index.html'), file + ' links to index.html');
});

test('the app chooser opens Luc and Max', () => {
  const chooser = read('index.html');
  assert.ok(chooser.includes('href="luc.html"'), 'no link to luc.html');
  assert.ok(chooser.includes('href="max/"'), 'no link to max/');
  assert.deepStrictEqual(loadedFiles(chooser), ['logo.png', 'fonts/oswald.woff2', 'fonts/share-tech-mono.woff2'], 'the chooser should load no file of either app');
  assert.ok(!/fonts\.(googleapis|gstatic)\.com/.test(chooser), 'the chooser waits for the fonts of another site');
  for (const [, font] of chooser.matchAll(/url\("(fonts\/[^"]+)"\)/g)) assert.ok(fs.existsSync(path.join(__dirname, '..', font)), font);
});

test("Max's service worker keeps a copy of every file Max loads, and only files that exist", () => {
  const { FILES } = loadServiceWorker();
  for (const file of FILES) {
    const fullPath = path.join(maxFolder, file === './' ? 'index.html' : file);
    assert.ok(fs.existsSync(fullPath), 'sw.js lists ' + file + ', which does not exist');
  }
  for (const page of maxPages) {
    assert.ok(FILES.includes(page.replace('max/', '')), 'sw.js does not list ' + page);
    for (const file of loadedFiles(read(page))) assert.ok(FILES.includes(file), 'sw.js does not list ' + file + ' (loaded by ' + page + ')');
  }
});

test("Max's service worker cache is named so that it only ever deletes its own old caches", () => {
  const { CACHE_PREFIX, CACHE } = loadServiceWorker();
  assert.strictEqual(CACHE_PREFIX, 'liberty-finance-max-');
  assert.ok(CACHE.startsWith(CACHE_PREFIX));
  assert.ok(read('max/sw.js').includes('name.startsWith(CACHE_PREFIX)'), 'activate must delete only caches named with CACHE_PREFIX');
});

test("Max's manifest stays inside max/ and its icons exist", () => {
  const manifest = JSON.parse(read('max/manifest.json'));
  assert.strictEqual(manifest.start_url, './');
  assert.strictEqual(manifest.scope, './');
  assert.strictEqual(manifest.display, 'standalone');
  const sizes = new Set();
  for (const icon of manifest.icons) {
    assert.ok(fs.existsSync(path.join(maxFolder, icon.src)), icon.src + ' does not exist');
    sizes.add(icon.sizes);
  }
  assert.ok(sizes.has('192x192') && sizes.has('512x512'), 'installing needs 192px and 512px icons');
  assert.ok(manifest.icons.some((icon) => icon.purpose === 'maskable'), 'Android needs a maskable icon');
});

test('each app has its own changelog whose first line names its version', () => {
  assert.match(read('version.txt').trim().split(/\r?\n/)[0], /^v1\./);
  assert.match(read('max/version.txt').trim().split(/\r?\n/)[0], /^v2\./);
});
