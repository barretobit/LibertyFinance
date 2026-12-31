/* ===== The language of the pages (js/language.js) =====
 *
 * The pages and scripts are written in English. In another language their texts are looked up in one
 * file, js/languages/{language}/{part}.js, by the English text itself: a text without a translation,
 * or one that changed since, shows in English.
 *
 *   <script src="js/language.js?v=1" data-texts="app"></script>
 *
 * The first script of every page. data-texts: the part the page needs ("app", "landing", "legal").
 * A page without it is always in English: the game and the management page.
 *
 * Nobody waits for a translation:
 *   - In English nothing is loaded and nothing is done.
 *   - The texts of the language picked are kept in this browser (localStorage), so a page has them at
 *     once, without asking for a file. Only the first page after a new version loads them, together
 *     with its styles. "?v=" of this script is also the version of the texts: raise it in all pages
 *     when a text changes.
 *   - The page is translated while the browser reads it, before it is drawn.
 *
 * In a page: every text and every aria-label, title, placeholder and alt is translated by itself.
 *   data-translate      a sentence with links or other elements in it is one text. An element is written
 *                       as <1>…</1> in the translation, the second one as <2>…</2>.
 *   data-context="…"    tells apart two texts that are the same in English only (see context below).
 *   translate="no"      stays as it is, with all that is in it.
 *   data-translated     hidden in English, shown in the other languages.
 *
 * In a script: translate('Delete {name}?', { name }), and translateCount() where a number decides.
 * The text is always written out there, never put together, as tests/max-languages.test.js looks for it.
 *
 * js/preferences-sync.js keeps the language in the login.
 */

const MaxLanguage = (() => {
  // locale: how the browser writes a weekday, and which voice a screen reader takes.
  const LANGUAGES = [
    { id: 'en', name: 'English', locale: 'en-GB' },
    { id: 'de', name: 'Deutsch', locale: 'de-CH' },
    { id: 'fr', name: 'Français', locale: 'fr-CH' },
    { id: 'it', name: 'Italiano', locale: 'it-CH' },
    { id: 'es', name: 'Español', locale: 'es-ES' },
    { id: 'pt', name: 'Português', locale: 'pt-PT' },
  ];
  const ENGLISH = LANGUAGES[0];
  const KEY = 'liberty-finance-language';
  // Picked in this visit and not in the login yet (sessionStorage).
  const WAITING_KEY = 'liberty-finance-language-waiting';
  const TEXTS_KEY = 'liberty-finance-texts-';
  const ATTRIBUTES = ['aria-label', 'title', 'placeholder', 'alt'];

  // Without a page (the tests) everything stays in English.
  const ownScript = typeof document === 'undefined' ? null : document.currentScript || null;
  const ownPart = ownScript ? ownScript.dataset.texts || null : null;
  const version = ownScript ? (/\?v=(\w+)/.exec(ownScript.getAttribute('src')) || ['', '0'])[1] : '0';

  let language = ENGLISH;
  let texts = Object.create(null);

  // ==================== What this browser keeps ====================

  // The id picked here, or null: never picked, or storage is blocked.
  function picked() {
    try {
      const id = localStorage.getItem(KEY);
      return LANGUAGES.some((known) => known.id === id) ? id : null;
    } catch (storageError) {
      return null;
    }
  }

  function keep(id) {
    try {
      localStorage.setItem(KEY, id);
    } catch (storageError) {
      // the next page is in English
    }
  }

  function isWaiting() {
    try {
      return sessionStorage.getItem(WAITING_KEY) !== null;
    } catch (storageError) {
      return false;
    }
  }

  function setWaiting(waits) {
    try {
      if (waits) sessionStorage.setItem(WAITING_KEY, 'true');
      else sessionStorage.removeItem(WAITING_KEY);
    } catch (storageError) {
      // not saved in the login
    }
  }

  // The texts of a part, when those of this language and version are kept here.
  function keptTexts(id, part) {
    try {
      const kept = JSON.parse(localStorage.getItem(TEXTS_KEY + part));
      return kept && kept.language === id && kept.version === version ? kept.texts : null;
    } catch (storageError) {
      return null;
    }
  }

  // ==================== The files with the texts ====================

  const addressOf = (id, part) => 'js/languages/' + id + '/' + part + '.js?v=' + version;

  function use(id, added) {
    language = LANGUAGES.find((known) => known.id === id);
    Object.assign(texts, added);
    document.documentElement.lang = language.locale;
  }

  // Called by the files: { 'English text': 'its translation' }.
  function add(id, part, added) {
    try {
      localStorage.setItem(TEXTS_KEY + part, JSON.stringify({ language: id, version, texts: added }));
    } catch (storageError) {
      // loaded again by the next page
    }
    if (part === ownPart && id === startLanguage) use(id, added);
  }

  // Loads the texts of a part for the pages after this one. Answers when they are here, or cannot be.
  function load(id, part) {
    if (id === ENGLISH.id || keptTexts(id, part)) return Promise.resolve();
    return new Promise((resolve) => {
      const file = document.createElement('script');
      file.src = addressOf(id, part);
      file.onload = file.onerror = () => {
        file.remove();
        resolve();
      };
      document.head.append(file);
    });
  }

  // ==================== Texts ====================

  // context: for an English text with two meanings, { context: 'verb' }. Its translation is found
  // under 'Close|verb'.
  const keyOf = (text, context) => (context ? text + '|' + context : text);

  function fill(text, values) {
    return text.replace(/\{(\w+)\}/g, (placeholder, name) => (name in values ? values[name] : placeholder));
  }

  // The text in the language of the page, with { name: value } in the place of {name}.
  function translate(text, values) {
    const translated = texts[keyOf(text, values && values.context)] || text;
    return values ? fill(translated, values) : translated;
  }

  // One of two texts, by the rules of the language: French says "0 compte", the others "0 accounts".
  // {count} is there without being given.
  function translateCount(count, one, many, values) {
    const isOne = language.id === 'fr' ? count >= 0 && count < 2 : count === 1;
    return translate(isOne ? one : many, { count, ...values });
  }

  // A message of the API, which always answers in English. Its numbers are {0}, {1}… in the translation.
  function translateMessage(message) {
    if (language === ENGLISH) return message;
    if (texts[message]) return texts[message];
    const numbers = [];
    const pattern = message.replace(/\d+/g, (number) => '{' + (numbers.push(number) - 1) + '}');
    return texts[pattern] ? fill(texts[pattern], numbers) : message;
  }

  // A name inside a sentence: "the deposit of 25 Dec". German keeps the capital of its nouns.
  function inSentence(name) {
    return language.id === 'de' ? name : name.toLowerCase();
  }

  // The first letter as a capital: a month alone is written small in most languages, but not in a title.
  function capitalized(text) {
    return text.charAt(0).toUpperCase() + text.slice(1);
  }

  // ==================== The page itself ====================

  const withSingleSpaces = (text) => text.replace(/\s+/g, ' ').trim();

  function translateText(node) {
    const text = withSingleSpaces(node.data);
    if (!text) return;
    const parent = node.parentElement;
    const translated = texts[keyOf(text, parent && parent.dataset && parent.dataset.context)];
    if (!translated) return;
    // An option without a value sends its text: that one stays English.
    if (parent.localName === 'option' && !parent.hasAttribute('value')) parent.setAttribute('value', text);
    node.data = node.data.replace(/\S[\s\S]*\S|\S/, () => translated);
  }

  function translateAttributes(element) {
    for (const name of ATTRIBUTES) {
      const text = element.getAttribute(name);
      const translated = text && texts[withSingleSpaces(text)];
      if (translated) element.setAttribute(name, translated);
    }
    if (element.hasAttribute('data-translated')) element.hidden = false;
  }

  // data-translate: "By signing up you accept the <1>terms</1>."
  function translateSentence(element) {
    const children = [...element.children];
    const text = withSingleSpaces([...element.childNodes].map((node) => {
      if (node.nodeType === Node.TEXT_NODE) return node.data;
      if (node.nodeType !== Node.ELEMENT_NODE) return '';
      const number = children.indexOf(node) + 1;
      return '<' + number + '>' + node.textContent + '</' + number + '>';
    }).join(''));
    const translated = texts[text];
    if (!translated) return;
    const nodes = translated.split(/(<\d>[\s\S]*?<\/\d>)/).filter(Boolean).map((piece) => {
      const match = /^<(\d)>([\s\S]*)<\/\d>$/.exec(piece);
      if (!match) return piece;
      const child = children[match[1] - 1];
      child.textContent = match[2];
      return child;
    });
    element.replaceChildren(...nodes);
  }

  const isLeftAlone = (element) => Boolean(element && element.closest('[translate="no"], script, style'));

  function translateNode(node) {
    if (!node.parentElement) return;
    if (node.nodeType === Node.ELEMENT_NODE) {
      if (isLeftAlone(node)) return;
      translateAttributes(node);
      if (node.hasAttribute('data-translate')) translateSentence(node);
    } else if (node.nodeType === Node.TEXT_NODE && !isLeftAlone(node.parentElement) && !node.parentElement.closest('[data-translate]')) {
      translateText(node);
    }
  }

  // Follows the browser while it reads the page, and translates what it has read before that is drawn.
  // From the first script in the body on, the scripts write their texts themselves.
  function translateWhileReading() {
    let unfinished = [];

    function stop() {
      observer.disconnect();
      document.removeEventListener('DOMContentLoaded', stop);
      unfinished.forEach(translateNode);
      unfinished = [];
    }

    const observer = new MutationObserver((changes) => {
      for (const change of changes) unfinished.push(...change.addedNodes);
      if (unfinished.some((node) => node.localName === 'script' && node.parentElement === document.body)) return stop();
      // The last one may still go on, and so may what it is in.
      const last = unfinished[unfinished.length - 1];
      const isFinished = (node) => node !== last && !node.contains(last);
      const finished = unfinished.filter(isFinished);
      unfinished = unfinished.filter((node) => !isFinished(node));
      finished.forEach(translateNode);
      // What the translation itself changed is not read again.
      observer.takeRecords();
    });
    observer.observe(document.documentElement, { childList: true, subtree: true });
    document.addEventListener('DOMContentLoaded', stop);
  }

  // ==================== Picking ====================

  // Another language, picked by the user. The page shows it once it is loaded again.
  async function choose(id) {
    keep(id);
    setWaiting(true);
    if (ownPart) await load(id, ownPart);
  }

  // The language of the login that is signed in. Answers whether it is another one than the page's.
  async function follow(id) {
    if (!LANGUAGES.some((known) => known.id === id) || id === (picked() || ENGLISH.id)) return false;
    keep(id);
    // Storage is blocked, or the page is always in English: nothing would change.
    if (picked() !== id || !ownPart) return false;
    await load(id, ownPart);
    return true;
  }

  // The browser gets the texts of all languages, for a picker somebody is on the way to: whatever is
  // picked there then shows at once.
  function prepare() {
    LANGUAGES.filter(({ id }) => id !== ENGLISH.id && !keptTexts(id, ownPart)).forEach(({ id }) => {
      const link = document.createElement('link');
      Object.assign(link, { rel: 'prefetch', as: 'script', href: addressOf(id, ownPart) });
      document.head.append(link);
    });
  }

  // <language-picker>: a list of the languages, for the pages without a login.
  function definePicker() {
    customElements.define('language-picker', class extends HTMLElement {
      connectedCallback() {
        const select = document.createElement('select');
        select.setAttribute('aria-label', translate('Language'));
        select.append(...LANGUAGES.map(({ id, name }) => new Option(name, id)));
        select.value = picked() || ENGLISH.id;
        select.addEventListener('pointerenter', prepare, { once: true });
        select.addEventListener('focus', prepare, { once: true });
        select.addEventListener('change', async () => {
          select.disabled = true;
          await choose(select.value);
          location.reload();
        });
        this.setAttribute('translate', 'no');
        this.replaceChildren(select);
      }
    });
  }

  // ==================== Start ====================

  const startLanguage = ownPart ? picked() || ENGLISH.id : ENGLISH.id;

  if (startLanguage !== ENGLISH.id) {
    const kept = keptTexts(startLanguage, ownPart);
    if (kept) use(startLanguage, kept);
    // Written, not added: the browser goes on with the page only once it has run.
    else document.write('<script src="' + addressOf(startLanguage, ownPart) + '"></' + 'script>');
    translateWhileReading();
    // Whoever reads the landing page signs in next.
    if (ownPart === 'landing') window.addEventListener('load', () => setTimeout(() => load(startLanguage, 'app'), 1000));
  }
  if (ownPart) definePicker();

  return {
    LANGUAGES,
    translate, translateCount, translateMessage, inSentence, capitalized,
    add, choose, follow, prepare, picked, isWaiting,
    markSaved: () => setWaiting(false),
    locale: () => language.locale,
    isEnglish: () => language === ENGLISH,
  };
})();
