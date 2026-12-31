// Every text that needs a translation, found in the pages and scripts themselves: by part
// ("app", "landing", "legal"), as js/language.js looks them up. Used by tests/max-languages.test.js.
const fs = require('fs');
const path = require('path');
const { loadScripts } = require('./helpers');

const repositoryRoot = path.join(__dirname, '..');
const PARTS = ['app', 'landing', 'legal'];
const ATTRIBUTES = ['aria-label', 'title', 'placeholder', 'alt'];
const ELEMENTS_WITHOUT_END = ['area', 'br', 'hr', 'img', 'input', 'link', 'meta', 'source', 'wbr'];
const ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', nbsp: ' ', middot: '·', hellip: '…', ndash: '–', mdash: '—', times: '×',
  larr: '←', rarr: '→', uarr: '↑', darr: '↓', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', minus: '−', copy: '©',
};

// The same in every language: names, and what only a program reads.
const SAME_EVERYWHERE = [
  'Liberty Finance', 'Wall Street', 'Vaulty', 'YouTube', 'contact@libertyfinance.ch', 'XL',
];

// What the API answers, always in English (LibertyFinanceApi: Endpoints, Rules, Setup). A number in it
// is {0}, a second one {1}.
const API_MESSAGES = [
  'Invalid login or password.',
  'Too many failed logins. Try again in {0} minutes.',
  'This is not your current password.',
  'Enter your current password.',
  'This email is already registered.',
  'This username is already taken.',
  'Name must be {0} to {1} characters.',
  'Email is not valid.',
  'Username must be {0} to {1} characters: letters, numbers, _ . or -.',
  'Password must be {0} to {1} characters.',
  'Main currency must be three capital letters, such as CHF.',
  'This account has a history, which would be lost. Close it instead.',
  'This portfolio has accounts, also counting closed ones. Move them to another portfolio first.',
  'The value of this account comes from the market: it takes buys and sells only.',
  'A trade in this account needs the symbol of its stock or fund.',
  'The amount of a buy is above {0}, that of a sell below.',
  'The total paid is less than the shares cost.',
  'The total received is more than the shares brought.',
  'This list is full: it already has {0} items.',
  'A text is too long.',
  'A number is too large.',
  'There are no market prices at the moment. Try again later.',
  'Too many requests. Try again later.',
  'Too many requests. Try again in {0} seconds.',
  'Too many requests. Try again in {0} minutes.',
  'Liberty Finance is not available in your country.',
  'Unexpected error.',
];

const read = (file) => fs.readFileSync(path.join(repositoryRoot, file), 'utf8');
const withSingleSpaces = (text) => text.replace(/\s+/g, ' ').trim();
const hasWords = (text) => /\p{L}{2}|\d\p{L}/u.test(text);

function withoutEntities(text) {
  return text.replace(/&(#x?)?(\w+);/g, (entity, number, name) => {
    if (number) return String.fromCodePoint(parseInt(name, number === '#x' ? 16 : 10));
    if (!(name in ENTITIES)) throw new Error('Unknown entity: ' + entity);
    return ENTITIES[name];
  });
}

// ==================== Pages ====================

// The part of a page and the scripts it loads: { part, scripts }. part: null for a page always in English.
function pageOf(file) {
  const source = read(file);
  const tag = /<script src="js\/language\.js[^"]*"(?: data-texts="(\w+)")?>/.exec(source);
  return {
    part: (tag && tag[1]) || null,
    scripts: [...source.matchAll(/<script[^>]* src="(js\/[^"?]+)/g)].map((match) => match[1]),
  };
}

function attributesOf(tag) {
  return Object.fromEntries([...tag.matchAll(/([\w-]+)(?:="([^"]*)")?/g)].slice(1).map((match) => [match[1], withoutEntities(match[2] || '')]));
}

// The texts of a page as js/language.js reads them.
function textsOfPage(file) {
  const texts = [];
  const add = (text, context) => {
    const wanted = withSingleSpaces(text);
    if (hasWords(wanted)) texts.push(context ? wanted + '|' + context : wanted);
  };
  const source = read(file).replace(/<!--[\s\S]*?-->/g, '').replace(/<(script|style)\b[\s\S]*?<\/\1>/g, '');
  const open = [];
  for (const [piece] of source.matchAll(/<[^>]+>|[^<]+/g)) {
    const parent = open[open.length - 1];
    if (!piece.startsWith('<')) {
      if (!parent || parent.isLeftAlone) continue;
      if (parent.sentence) parent.sentence.text += withoutEntities(piece);
      else add(withoutEntities(piece), parent.context);
      continue;
    }
    const name = /^<\/?([\w-]+|!)/.exec(piece)[1];
    if (name === '!') continue;
    if (piece.startsWith('</')) {
      open.pop();
      if (parent.name !== name) throw new Error(file + ': <' + parent.name + '> is closed by </' + name + '>');
      if (parent.sentence && !parent.number) add(parent.sentence.text);
      else if (parent.number) parent.sentence.text += '</' + parent.number + '>';
      continue;
    }
    const attributes = attributesOf(piece);
    const element = { name, context: attributes['data-context'], isLeftAlone: (parent && parent.isLeftAlone) || attributes.translate === 'no' };
    if (!element.isLeftAlone) ATTRIBUTES.forEach((attribute) => attributes[attribute] && add(attributes[attribute]));
    if (parent && parent.sentence) {
      if (parent.number) throw new Error(file + ': an element in an element of a data-translate sentence');
      element.sentence = parent.sentence;
      element.number = ++parent.sentence.elements;
      element.sentence.text += '<' + element.number + '>';
    } else if ('data-translate' in attributes) {
      element.sentence = { text: '', elements: 0 };
    }
    if (!piece.endsWith('/>') && !ELEMENTS_WITHOUT_END.includes(name)) open.push(element);
  }
  return texts;
}

// ==================== Scripts ====================

// The strings of a script and what is around them: the code without its comments, every string in its
// place as "«number»".
function readScript(source) {
  const strings = [];
  // A comment, a string, or a pattern (after a sign that a value can follow).
  const code = source.replace(
    /\/\/[^\n]*|\/\*[\s\S]*?\*\/|'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"|`(?:[^`\\]|\\.)*`|(?<=[=(,:!&|?[{};]\s*|return\s+)\/(?:[^/\\\n[]|\\.|\[(?:[^\]\\\n]|\\.)*\])+\/\w*/g,
    (piece) => {
      if (piece.startsWith('//') || piece.startsWith('/*')) return ' ';
      if (piece.startsWith('/')) return 'PATTERN';
      if (piece.startsWith('`')) return 'TEMPLATE';
      strings.push(new Function('return ' + piece)());
      return '«' + (strings.length - 1) + '»';
    },
  );
  return { code, strings };
}

// The texts given to translate() and translateCount(), and the calls whose text is not written out.
function textsOfScript(file) {
  const { code, strings } = readScript(read(file));
  const texts = [];
  const unreadable = [];
  for (const match of code.matchAll(/(?<!function )\b(translate|translateCount)\(/g)) {
    const rest = code.slice(match.index + match[0].length);
    if (match[1] === 'translateCount') {
      const both = /^[^«]*?,\s*«(\d+)»,\s*«(\d+)»\s*[,)]/.exec(rest);
      if (both) texts.push(strings[both[1]], strings[both[2]]);
      else unreadable.push(rest.slice(0, 60));
      continue;
    }
    const one = /^\s*«(\d+)»\s*(?:\)|,(?:\s*\{\s*context: «(\d+)»)?)/.exec(rest);
    if (one) texts.push(strings[one[1]] + (one[2] ? '|' + strings[one[2]] : ''));
    else unreadable.push(rest.slice(0, 60));
  }
  return { texts, unreadable };
}

// The names in the lists of js/appearance-options.js are translated all at once there.
function namesOfOptions() {
  const { MaxAppearanceOptions } = loadScripts(['js/appearance-options.js'], ['MaxAppearanceOptions']);
  // The order ticket is only in the game. The title of a font is what the browser reads.
  const { ticket, font, ...lists } = MaxAppearanceOptions.LISTS;
  const named = [...Object.values(lists), MaxAppearanceOptions.LOOKS].flat();
  return [...named.flatMap(({ name, title }) => [name, title]), ...font.map(({ name }) => name)].filter((text) => text && hasWords(text));
}

// ==================== All of them ====================

// { app: Map { text: the first file with it }, landing, legal }
function textsByPart() {
  const byPart = Object.fromEntries(PARTS.map((part) => [part, new Map()]));
  const add = (part, file, texts) => texts.forEach((text) => {
    if (!byPart[part].has(text) && !SAME_EVERYWHERE.includes(text)) byPart[part].set(text, file);
  });
  const pages = fs.readdirSync(repositoryRoot).filter((file) => file.endsWith('.html'));
  for (const page of pages) {
    const { part, scripts } = pageOf(page);
    if (!part) continue;
    add(part, page, textsOfPage(page));
    scripts.forEach((script) => add(part, script, textsOfScript(script).texts));
  }
  add('app', 'js/appearance-options.js', namesOfOptions());
  add('app', 'the API', API_MESSAGES);
  return byPart;
}

module.exports = { PARTS, read, pageOf, textsOfScript, textsByPart };
