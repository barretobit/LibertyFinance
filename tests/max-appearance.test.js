// The colours of Max and of the game in it (js/colors.js, wallpapers.js, appearance*.js):
// everything stays readable, whatever is picked. What is picked: see max-preferences.test.js.
const fs = require('fs');
const path = require('path');
const { loadScripts, test, assert } = require('./helpers');

const FILES = ['js/colors.js', 'js/wallpapers.js', 'js/appearance-options.js', 'js/appearance.js'];
const { MaxColors, MaxWallpapers, MaxAppearanceOptions, MaxAppearance } = loadScripts(FILES, ['MaxColors', 'MaxWallpapers', 'MaxAppearanceOptions', 'MaxAppearance']);
const { LISTS } = MaxAppearanceOptions;
const DEFAULT = { surface: 'vault', accent: 'amber', market: 'classic', font: 'terminal', textSize: 'medium', wallpaper: 'spotlight', panels: 'solid', density: 'cozy', corners: 'round', width: 'wide' };
const { contrast, difference } = MaxColors;

const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const GAME_STYLES = ['css/game.css', 'css/game-settings.css'];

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

test('every list has different ids and names, and every wallpaper is drawn', () => {
  for (const [key, list] of Object.entries(LISTS)) {
    assert.strictEqual(new Set(list.map((option) => option.id)).size, list.length, key + ' has an id twice');
    assert.ok(list.every((option) => option.name), key + ' has an entry without a name');
  }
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

test('the game has no fixed color, and reads only variables that are set', () => {
  const set = new Set([...Object.keys(MaxAppearance.variables(DEFAULT)), ...[...read('css/app.css').matchAll(/^\s*(--[\w-]+):/gm)].map((match) => match[1])]);
  for (const file of GAME_STYLES) {
    const styles = read(file).replace(/\/\*[\s\S]*?\*\//g, '');
    assert.ok(!/#[0-9a-f]{3,8}\b(?=[^{}]*;)|rgba?\(|hsla?\(/i.test(styles), file + ' has a fixed color');
    assert.ok(!/font-size:\s*\d/.test(styles), file + ' has a fixed text size');
    for (const [, name] of styles.matchAll(/^\s*(--[\w-]+):/gm)) set.add(name);
  }
  for (const file of GAME_STYLES) for (const [, name] of read(file).matchAll(/var\((--[\w-]+)/g)) assert.ok(set.has(name), file + ' reads ' + name + ', which nobody sets');
  const styles = GAME_STYLES.map(read).join('\n') + read('css/app.css');
  for (const name of Object.keys(MaxAppearance.variables(DEFAULT))) assert.ok(styles.includes('var(' + name + ')'), name + ' is set and never read');
});

// Not the landing page (index.html), the disclaimer, the privacy policy, the terms and the page for refused countries: they have a look of their own and call no API.
test('every page puts its look on before its styles, and only the game says that it is one', () => {
  const folder = path.join(__dirname, '..');
  for (const file of fs.readdirSync(folder).filter((name) => name.endsWith('.html') && !['404.html', 'index.html', 'disclaimer.html', 'privacy.html', 'terms.html', 'blocked.html'].includes(name))) {
    const page = read(file);
    assert.ok(page.includes('js/preferences.js') && page.indexOf('js/preferences.js') < page.indexOf('href="css/app.css'), file + ' does not load js/preferences.js before its styles');
    assert.strictEqual(page.includes('data-app="game"'), file === 'game.html', file);
  }
});

test('the styles of Max have no fixed color, and read only variables that are set', () => {
  const files = ['app', 'navigation', 'settings', 'wall-street', 'status'].map((name) => 'css/' + name + '.css');
  const set = new Set(Object.keys(MaxAppearance.variables(DEFAULT)));
  const styles = files.map((file) => [file, read(file).replace(/\/\*[\s\S]*?\*\//g, '')]);
  for (const [, text] of styles) for (const [, name] of text.matchAll(/(--[\w-]+)\s*:/g)) set.add(name);
  // Set by the pages: how far a bar is filled, where a marker stands and so on.
  const scripts = fs.readdirSync(path.join(__dirname, '..', 'js')).filter((file) => file.endsWith('.js')).map((file) => read('js/' + file)).join('\n');
  for (const [, name] of scripts.matchAll(/setProperty\('(--[\w-]+)'/g)) set.add(name);
  for (const [file, text] of styles) {
    // The black of a mask is no color.
    const colors = text.replace(/(-webkit-)?mask:[^;]*;/g, '').match(/#[0-9a-f]{3,8}\b(?=[^{}]*;)|rgba?\([^)]*\)/gi) || [];
    assert.deepStrictEqual(colors, [], file + ' has a fixed color');
    for (const [, name, fallback] of text.matchAll(/var\((--[\w-]+)(,)?/g)) assert.ok(set.has(name) || fallback, file + ' reads ' + name + ', which nobody sets');
  }
});
