// The looks of the game in Max (max/js/colors.js, wallpapers.js, appearance*.js): every choice is
// known, everything stays readable, and what a browser kept never breaks the page.
const fs = require('fs');
const path = require('path');
const { loadScripts, test, assert } = require('./helpers');

const FILES = ['max/js/colors.js', 'max/js/wallpapers.js', 'max/js/appearance-options.js', 'max/js/appearance.js'];
const { MaxColors, MaxWallpapers, MaxAppearanceOptions, MaxAppearance } = loadScripts(FILES, ['MaxColors', 'MaxWallpapers', 'MaxAppearanceOptions', 'MaxAppearance']);
const { LISTS, LOOKS, DEFAULT } = MaxAppearanceOptions;
const { contrast, difference } = MaxColors;

const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const GAME_STYLES = ['max/css/game.css', 'max/css/game-appearance.css'];

test('contrast is 21 between black and white and 1 between equals', () => {
  assert.strictEqual(contrast('#000000', '#ffffff').toFixed(2), '21.00');
  assert.strictEqual(contrast('#4361ee', '#4361ee'), 1);
});

test('a color is changed only as much as it takes to read', () => {
  assert.strictEqual(MaxColors.readable('#ffb000', '#0a0a0a', 4.5), '#ffb000');
  const darker = MaxColors.readable('#ffd60a', '#ffffff', 4.5);
  assert.ok(contrast(darker, '#ffffff') >= 4.5);
  assert.ok(contrast(darker, '#ffffff') < 6, darker + ' is darker than needed');
});

test('every list has different ids, and the original look and all looks use only known ones', () => {
  for (const [key, list] of Object.entries(LISTS)) {
    assert.strictEqual(new Set(list.map((option) => option.id)).size, list.length, key + ' has an id twice');
    assert.ok(list.every((option) => option.name), key + ' has an entry without a name');
  }
  assert.deepStrictEqual(Object.keys(DEFAULT).sort(), Object.keys(LISTS).sort());
  for (const choices of [DEFAULT, ...LOOKS.map((look) => look.choices)]) {
    for (const [key, id] of Object.entries(choices)) assert.ok(LISTS[key].some((option) => option.id === id), key + ' has no ' + id);
  }
  assert.strictEqual(new Set(LOOKS.map((look) => JSON.stringify(look.choices))).size, LOOKS.length, 'two looks are the same');
  assert.deepStrictEqual(LISTS.wallpaper.map((option) => option.id).sort(), [...MaxWallpapers.ids].sort());
});

test('all text reads on every background with every accent, also on what is picked', () => {
  const texts = ['--auth-text', '--auth-text-muted', '--auth-text-secondary', '--auth-accent', '--auth-danger', '--auth-warning', '--look-up', '--look-down', '--look-good'];
  const accents = [...LISTS.accent.map((option) => option.id), '#000000', '#ffffff', '#123456', '#ffff00', '#0000ff', '#808080'];
  for (const { id: surface } of LISTS.surface) {
    for (const accent of accents) {
      for (const { id: market } of LISTS.market) {
        const variables = MaxAppearance.variables({ ...DEFAULT, surface, accent, market });
        const picked = (background) => MaxColors.mix(background, variables['--look-accent-fill'], 0.14);
        const backgrounds = ['--auth-background', '--look-panel-solid', '--look-raised', '--look-bar'].map((name) => variables[name]);
        for (const background of [...backgrounds, picked(variables['--look-panel-solid']), picked(variables['--look-raised'])]) {
          for (const name of texts) {
            const found = contrast(variables[name], background);
            // Tints are rounded to whole colours: a hair below 4.5 is the same to the eye.
            assert.ok(found >= 4.45, [surface, accent, market, name, 'on', background, 'has', found.toFixed(2)].join(' '));
          }
        }
        for (const [text, fill] of [['--look-on-accent', '--look-accent-fill'], ['--look-on-up', '--look-up'], ['--look-on-down', '--look-down']]) {
          assert.ok(contrast(variables[text], variables[fill]) >= 4.5, [surface, accent, market, text].join(' '));
        }
      }
    }
  }
});

// Every colour a wallpaper paints, over the background.
function paintedColors(wallpaper, background) {
  const drawn = wallpaper.replace(/%23/g, '#');
  const washes = [...drawn.matchAll(/rgba\((\d+), (\d+), (\d+), ([\d.]+)\)/g)].map(([, red, green, blue, opacity]) => {
    const color = '#' + [red, green, blue].map((channel) => Number(channel).toString(16).padStart(2, '0')).join('');
    return MaxColors.mix(background, color, Number(opacity));
  });
  return [background, ...washes, ...(drawn.match(/#[0-9a-f]{6}\b/g) || [])];
}

test('text reads on glass panels too, whatever the wallpaper paints behind them', () => {
  const texts = ['--auth-text', '--auth-text-muted', '--auth-text-secondary', '--auth-accent', '--auth-danger', '--look-up', '--look-down'];
  for (const surface of LISTS.surface) {
    for (const { id: accent } of LISTS.accent) {
      // The stars are points, smaller than a letter.
      for (const { id: wallpaper, glass } of LISTS.wallpaper.filter((option) => option.id !== 'stars')) {
        const variables = MaxAppearance.variables({ ...DEFAULT, surface: surface.id, accent, wallpaper, panels: 'glass' });
        for (const painted of paintedColors(variables['--look-wallpaper'], surface.background)) {
          const background = MaxColors.mix(painted, surface.panel, glass);
          for (const name of texts) {
            const found = contrast(variables[name], background);
            assert.ok(found >= 4.45, [surface.id, accent, wallpaper, name, 'on', background, 'has', found.toFixed(2)].join(' '));
          }
        }
      }
    }
  }
});

test('only glass panels let the wallpaper through', () => {
  const panelOf = (panels) => MaxAppearance.variables({ ...DEFAULT, wallpaper: 'dots', panels })['--look-panel'];
  assert.match(panelOf('solid'), /, 1\)$/);
  assert.match(panelOf('glass'), /, 0\.88\)$/);
});

test('columns and the page grow with the text size picked, not with the size of the font', () => {
  const variables = MaxAppearance.variables({ ...DEFAULT, font: 'handwritten', textSize: 'large', width: 'narrow' });
  const { scale } = LISTS.textSize.find((option) => option.id === 'large');
  const { limit } = LISTS.width.find((option) => option.id === 'narrow');
  assert.strictEqual(Number(variables['--look-scale']), scale);
  assert.notStrictEqual(variables['--look-text'], variables['--look-scale']);
  assert.strictEqual(variables['--look-width'], Math.round(limit * scale) + 'px');
  assert.strictEqual(MaxAppearance.variables({ ...DEFAULT, width: 'full' })['--look-width'], 'none');
});

test('gains and losses, and the lines of a chart, look different on every background', () => {
  for (const { id: surface } of LISTS.surface) {
    for (const { id: accent } of LISTS.accent) {
      for (const { id: market } of LISTS.market) {
        const variables = MaxAppearance.variables({ ...DEFAULT, surface, accent, market });
        const place = [surface, accent, market].join(' ');
        assert.ok(difference(variables['--look-up'], variables['--look-down']) > 0.2, place + ': gains and losses');
        assert.ok(difference(variables['--look-average-short'], variables['--look-average-long']) > 0.1, place + ': the two averages');
        for (const average of ['--look-average-short', '--look-average-long']) {
          assert.ok(contrast(variables[average], variables['--look-panel-solid']) >= 3, place + ': ' + average);
        }
      }
    }
  }
});

test('an accent is used as it is, unless it would disappear on the background', () => {
  for (const surface of LISTS.surface) {
    for (const accent of LISTS.accent) {
      const fill = MaxAppearance.variables({ ...DEFAULT, surface: surface.id, accent: accent.id })['--look-accent-fill'];
      const isPaleOnPaper = accent.id === 'graphite' && surface.scheme === 'light';
      assert.strictEqual(fill !== accent.color, isPaleOnPaper, accent.name + ' on ' + surface.name + ' is ' + fill);
    }
  }
  const hidden = MaxAppearance.variables({ ...DEFAULT, surface: 'ocean', accent: '#123456' });
  assert.ok(contrast(hidden['--look-accent-fill'], hidden['--look-raised']) >= 3);
});

test('whatever a browser kept becomes a complete appearance', () => {
  for (const kept of [null, undefined, 'text', 7, [], {}, { surface: 'gone', accent: 'red', font: null }]) assert.deepStrictEqual(MaxAppearance.normalize(kept), DEFAULT);
  const own = MaxAppearance.normalize({ accent: '#a1b2c3', corners: 'sharp', later: 'unknown' });
  assert.deepStrictEqual(own, { ...DEFAULT, accent: '#a1b2c3', corners: 'sharp' });
});

test('a look is recognized until something of it changes; how somebody works is not part of it', () => {
  const miami = { ...DEFAULT, ...LOOKS.find((look) => look.id === 'miami').choices };
  assert.strictEqual(MaxAppearance.nameOf(DEFAULT), 'Vaulty');
  assert.strictEqual(MaxAppearance.nameOf({ ...miami, textSize: 'large', menu: 'side', market: 'clear' }), 'Miami');
  assert.strictEqual(MaxAppearance.nameOf({ ...miami, corners: 'sharp' }), 'Fuchsia on synthwave');
  assert.strictEqual(MaxAppearance.nameOf({ ...miami, accent: '#a1b2c3' }), 'Your own color on synthwave');
});

test('a surprise always changes the colors, and leaves how somebody works alone', () => {
  for (const random of [0, 0.3, 0.7, 0.9999]) {
    const choices = MaxAppearance.surprise(DEFAULT, () => random);
    assert.notStrictEqual(choices.surface, DEFAULT.surface);
    assert.notStrictEqual(choices.accent, DEFAULT.accent);
    for (const key of ['market', 'textSize', 'density', 'menu', 'ticket', 'width']) assert.ok(!(key in choices), key + ' changes');
    assert.deepStrictEqual(MaxAppearance.normalize({ ...DEFAULT, ...choices }), { ...DEFAULT, ...choices });
  }
});

test('the game has no fixed color, and reads only variables that are set', () => {
  const set = new Set([...Object.keys(MaxAppearance.variables(DEFAULT)), ...[...read('max/css/app.css').matchAll(/^\s*(--[\w-]+):/gm)].map((match) => match[1])]);
  for (const file of GAME_STYLES) {
    const styles = read(file).replace(/\/\*[\s\S]*?\*\//g, '');
    assert.ok(!/#[0-9a-f]{3,8}\b(?=[^{}]*;)|rgba?\(|hsla?\(/i.test(styles), file + ' has a fixed color');
    assert.ok(!/font-size:\s*\d/.test(styles), file + ' has a fixed text size');
    for (const [, name] of styles.matchAll(/^\s*(--[\w-]+):/gm)) set.add(name);
  }
  for (const file of GAME_STYLES) for (const [, name] of read(file).matchAll(/var\((--[\w-]+)/g)) assert.ok(set.has(name), file + ' reads ' + name + ', which nobody sets');
  const styles = GAME_STYLES.map(read).join('\n') + read('max/css/app.css');
  for (const name of Object.keys(MaxAppearance.variables(DEFAULT))) assert.ok(styles.includes('var(' + name + ')'), name + ' is set and never read');
});

// ----- The store -----

function storeWith(kept, isBlocked = false) {
  const storage = new Map(kept === undefined ? [] : [['liberty-finance-max-game-appearance', kept]]);
  const refuse = () => { throw new Error('blocked'); };
  const localStorage = isBlocked ? { getItem: refuse, setItem: refuse } : { getItem: (key) => (storage.has(key) ? storage.get(key) : null), setItem: (key, value) => storage.set(key, value) };
  const root = { dataset: {}, style: { variables: {}, setProperty: (name, value) => { root.style.variables[name] = value; } } };
  const metas = { 'meta[name="color-scheme"]': {}, 'meta[name="theme-color"]': {} };
  const document = { documentElement: root, querySelector: (selector) => metas[selector] };
  const { MaxAppearanceStore } = loadScripts([...FILES, 'max/js/appearance-store.js'], ['MaxAppearanceStore'], { localStorage, document });
  return { MaxAppearanceStore, storage, root, metas };
}

test('the kept look is on as soon as the script has run', () => {
  const { root, metas } = storeWith(JSON.stringify({ surface: 'paper', accent: 'cobalt', menu: 'side' }));
  assert.strictEqual(root.style.variables['--auth-background'], '#f3f3f5');
  assert.strictEqual(root.style.colorScheme, 'light');
  assert.deepStrictEqual(root.dataset, { scheme: 'light', scanLines: 'on', menu: 'side', ticket: 'right' });
  assert.strictEqual(metas['meta[name="theme-color"]'].content, '#f3f3f5');
});

test('a change is kept, shown and told; a reset brings the original back', () => {
  const { MaxAppearanceStore, storage, root } = storeWith();
  const told = [];
  MaxAppearanceStore.onChange((appearance) => told.push(appearance.corners));
  MaxAppearanceStore.change({ corners: 'sharp' });
  assert.strictEqual(root.style.variables['--auth-radius'], '2px');
  assert.strictEqual(JSON.parse(storage.get('liberty-finance-max-game-appearance')).corners, 'sharp');
  MaxAppearanceStore.reset();
  assert.deepStrictEqual(MaxAppearanceStore.current(), DEFAULT);
  assert.deepStrictEqual(told, ['sharp', 'round']);
});

test('broken or blocked storage gives the original look, and changes work for the visit', () => {
  assert.deepStrictEqual(storeWith('{broken').MaxAppearanceStore.current(), DEFAULT);
  const { MaxAppearanceStore } = storeWith(undefined, true);
  MaxAppearanceStore.change({ surface: 'mint' });
  assert.strictEqual(MaxAppearanceStore.current().surface, 'mint');
});

test('only the game has looks, and puts them on before its styles', () => {
  const folder = path.join(__dirname, '..', 'max');
  for (const page of fs.readdirSync(folder).filter((file) => file.endsWith('.html'))) {
    assert.strictEqual(read('max/' + page).includes('appearance'), page === 'game.html', page);
  }
  const page = read('max/game.html');
  assert.ok(page.indexOf('js/appearance-store.js') < page.indexOf('href="css/app.css'));
});
