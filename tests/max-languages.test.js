// The languages of the pages: js/language.js, js/languages/ and the texts in the pages and scripts
const fs = require('fs');
const path = require('path');
const { loadScripts, test, assert } = require('./helpers');
const { PARTS, read, pageOf, textsOfScript, textsByPart } = require('./translation-texts');

const { MaxLanguage } = loadScripts(['js/language.js'], ['MaxLanguage']);
const OTHER_LANGUAGES = MaxLanguage.LANGUAGES.map(({ id }) => id).filter((id) => id !== 'en');
const ALWAYS_ENGLISH = ['404.html', 'game.html', 'mgmt.html'];
const wanted = textsByPart();

// The texts of a file in js/languages/, and which language and part it says it is.
function translationsOf(id, part) {
  const added = [];
  loadScripts(['js/languages/' + id + '/' + part + '.js'], [], { MaxLanguage: { add: (...given) => added.push(given) } });
  assert.strictEqual(added.length, 1);
  assert.deepStrictEqual(added[0].slice(0, 2), [id, part]);
  return added[0][2];
}

const everyFile = OTHER_LANGUAGES.flatMap((id) => PARTS.map((part) => ({ id, part, name: id + '/' + part + '.js', texts: translationsOf(id, part) })));

// {name} and <1>…</1>, which a translation must have too, in any order.
const placeholdersOf = (text) => (text.match(/\{\w+\}|<\/?\d>/g) || []).sort();

test('every text of the pages and scripts has a translation in every language, and no other is kept', () => {
  everyFile.forEach(({ part, name, texts }) => {
    const missing = [...wanted[part]].filter(([text]) => !texts[text]).map(([text, file]) => file + ': ' + text);
    assert.deepStrictEqual(missing, [], name + ' misses');
    assert.deepStrictEqual(Object.keys(texts).filter((text) => !wanted[part].has(text)), [], name + ' has more than the pages');
  });
});

test('a translation has the same places for names and numbers, and the same links', () => {
  everyFile.forEach(({ name, texts }) => {
    Object.entries(texts).forEach(([text, translation]) => assert.deepStrictEqual(placeholdersOf(translation), placeholdersOf(text), name + ': ' + text));
  });
});

test('a translation starts and ends without spaces, and ends as a sentence where the English one does', () => {
  everyFile.forEach(({ name, texts }) => {
    Object.entries(texts).forEach(([text, translation]) => {
      assert.strictEqual(translation, translation.trim(), name + ': ' + text);
      const [end, translatedEnd] = [text, translation].map((given) => /[.?…:]$/.exec(given.split('|')[0])?.[0]);
      if (!/\b(Pkt|janv|févr|avr|juil|sept|oct|nov|déc|máx|max)\.$/i.test(translation)) assert.strictEqual(translatedEnd, end, name + ': ' + text);
    });
  });
});

test('the German of Switzerland, the Portuguese of Portugal', () => {
  everyFile.filter(({ id }) => id === 'de').forEach(({ name, texts }) => Object.values(texts).forEach((text) => assert.ok(!text.includes('ß'), name + ': ' + text)));
  const brazilian = /\b(você|senha|usuário|arquivo|tela|celular|salvar|deletar|cadastr\w*|aplicativo)\b/i;
  everyFile.filter(({ id }) => id === 'pt').forEach(({ name, texts }) => Object.values(texts).forEach((text) => assert.ok(!brazilian.test(text), name + ': ' + text)));
});

test('scripts write out the text they translate, so that it can be found', () => {
  const dynamic = ['js/language.js', 'js/appearance-options.js'];
  fs.readdirSync(path.join(__dirname, '..', 'js')).filter((file) => file.endsWith('.js')).map((file) => 'js/' + file).filter((file) => !dynamic.includes(file)).forEach((file) => {
    assert.deepStrictEqual(textsOfScript(file).unreadable, [], file);
  });
});

test('the questions of the landing page fit a small phone', () => {
  const questions = textsOfScript('js/landing.js').texts;
  assert.strictEqual(questions.length, 4);
  everyFile.filter(({ part }) => part === 'landing').forEach(({ name, texts }) => {
    questions.forEach((question) => assert.ok(texts[question].length <= 26, name + ': ' + texts[question]));
  });
});

test('every page has the language first, the game and the management page stay in English', () => {
  fs.readdirSync(path.join(__dirname, '..')).filter((file) => file.endsWith('.html')).forEach((page) => {
    const { part, scripts } = pageOf(page);
    assert.strictEqual(part === null, ALWAYS_ENGLISH.includes(page), page);
    if (page === '404.html') return;
    assert.strictEqual(scripts[0], 'js/language.js', page);
    const source = read(page);
    assert.ok(source.indexOf('js/language.js') < source.indexOf('<title>'), page + ': before the title');
  });
});

test('all pages load the same version of js/language.js: it is that of the texts too', () => {
  const versions = fs.readdirSync(path.join(__dirname, '..')).filter((file) => file.endsWith('.html')).flatMap((page) => read(page).match(/js\/language\.js\?v=\w+/g) || []);
  assert.strictEqual(new Set(versions).size, 1);
});

test('without a page everything is in English', () => {
  assert.ok(MaxLanguage.isEnglish());
  assert.strictEqual(MaxLanguage.translate('Delete {name}?', { name: 'Gold' }), 'Delete Gold?');
  assert.strictEqual(MaxLanguage.translate('Change', { context: 'verb' }), 'Change');
  assert.strictEqual(MaxLanguage.translateCount(1, '1 account', '{count} accounts'), '1 account');
  assert.strictEqual(MaxLanguage.translateCount(0, '1 account', '{count} accounts'), '0 accounts');
  assert.strictEqual(MaxLanguage.translateMessage('This list is full: it already has 40 items.'), 'This list is full: it already has 40 items.');
  assert.strictEqual(MaxLanguage.inSentence('Deposit'), 'deposit');
});

// ==================== In a browser ====================

// A page as far as js/language.js needs one before the first element: what it writes into the page
// and loads, and what stays in the browser.
function openPage({ part, version = '7', kept = {}, session = {} }) {
  const storageOf = (values) => ({ getItem: (key) => values[key] ?? null, setItem: (key, value) => { values[key] = String(value); }, removeItem: (key) => delete values[key] });
  const written = [];
  const loaded = [];
  const document = {
    currentScript: { dataset: part ? { texts: part } : {}, getAttribute: () => 'js/language.js?v=' + version },
    documentElement: {},
    write: (text) => written.push(text),
    addEventListener() {},
    createElement: () => ({ remove() {} }),
    head: { append: (element) => { loaded.push(element.src || element.href); if (element.onload) element.onload(); } },
  };
  const page = loadScripts(['js/language.js'], ['MaxLanguage'], {
    document, localStorage: storageOf(kept), sessionStorage: storageOf(session),
    MutationObserver: class { observe() {} }, customElements: { define() {} }, HTMLElement: class {}, window: { addEventListener() {} },
  });
  return { MaxLanguage: page.MaxLanguage, document, written, loaded, kept, session };
}

const LANGUAGE_KEY = 'liberty-finance-language';
const openGermanPage = (kept = {}) => openPage({ part: 'app', kept: { [LANGUAGE_KEY]: 'de', ...kept } });

test('in English a page loads and keeps nothing', () => {
  const page = openPage({ part: 'app' });
  assert.deepStrictEqual([page.written, page.loaded, page.kept], [[], [], {}]);
  assert.strictEqual(page.MaxLanguage.picked(), null);
});

test('the texts are loaded once and then kept, until there is a new version', () => {
  const first = openGermanPage();
  assert.deepStrictEqual(first.written, ['<script src="js/languages/de/app.js?v=7"></script>']);
  first.MaxLanguage.add('de', 'app', { Save: 'Speichern', 'Change|verb': 'Ändern', '1 account': '1 Konto', '{count} accounts': '{count} Konten', 'Too many requests. Try again in {0} seconds.': 'Zu viele Anfragen: {0} Sekunden.' });
  assert.strictEqual(first.document.documentElement.lang, 'de-CH');

  const second = openPage({ part: 'app', kept: first.kept });
  assert.deepStrictEqual([second.written, second.loaded], [[], []]);
  const { translate, translateCount, translateMessage, inSentence } = second.MaxLanguage;
  assert.strictEqual(translate('Save'), 'Speichern');
  assert.strictEqual(translate('Change', { context: 'verb' }), 'Ändern');
  assert.strictEqual(translate('Something new'), 'Something new');
  assert.strictEqual(translateCount(3, '1 account', '{count} accounts'), '3 Konten');
  assert.strictEqual(translateMessage('Too many requests. Try again in 40 seconds.'), 'Zu viele Anfragen: 40 Sekunden.');
  assert.strictEqual(inSentence('Einzahlung'), 'Einzahlung');

  assert.strictEqual(openPage({ part: 'app', version: '8', kept: first.kept }).written.length, 1);
});

test('the game stays in English and loads nothing, whatever is picked', () => {
  const page = openPage({ part: null, kept: { [LANGUAGE_KEY]: 'de' } });
  assert.ok(page.MaxLanguage.isEnglish());
  assert.deepStrictEqual([page.written, page.loaded], [[], []]);
});

test('French counts none as one', () => {
  const page = openPage({ part: 'app', kept: { [LANGUAGE_KEY]: 'fr' } });
  page.MaxLanguage.add('fr', 'app', { '1 account': '{count} compte', '{count} accounts': '{count} comptes' });
  assert.strictEqual(page.MaxLanguage.translateCount(0, '1 account', '{count} accounts'), '0 compte');
  assert.strictEqual(page.MaxLanguage.translateCount(2, '1 account', '{count} accounts'), '2 comptes');
});

test('a language picked waits for the login; that of the login is followed', async () => {
  const visitor = openPage({ part: 'landing' });
  await visitor.MaxLanguage.choose('it');
  assert.strictEqual(visitor.kept[LANGUAGE_KEY], 'it');
  assert.deepStrictEqual(visitor.loaded, ['js/languages/it/landing.js?v=7']);
  assert.ok(visitor.MaxLanguage.isWaiting());
  visitor.MaxLanguage.markSaved();
  assert.ok(!visitor.MaxLanguage.isWaiting());

  const user = openPage({ part: 'app' });
  assert.strictEqual(await user.MaxLanguage.follow('en'), false);
  assert.strictEqual(await user.MaxLanguage.follow('nonsense'), false);
  assert.strictEqual(await user.MaxLanguage.follow('pt'), true);
  assert.strictEqual(user.kept[LANGUAGE_KEY], 'pt');
  assert.ok(!user.MaxLanguage.isWaiting());
});
