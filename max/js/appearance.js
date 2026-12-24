/* ===== How the page looks (max/js/appearance.js) =====
 *
 * Turns an appearance (one id per list of js/appearance-options.js) into the CSS variables and
 * attributes the stylesheets read, so that no stylesheet knows which look is on:
 *
 *   --auth-*   the variables every page of Max has (css/app.css), here with other values
 *   --look-*   the ones only a page with looks needs
 *   data-*     on the root element, for what changes more than a value: the place of the menu …
 *
 * Any accent goes with any background: text and lines get as much darker or lighter as they need.
 */

const MaxAppearance = (() => {
  const { isColor, mix, withOpacity, contrast, readable, textOn, difference } = MaxColors;
  const { LISTS, LOOKS, DEFAULT } = MaxAppearanceOptions;
  // WCAG 2: small text, and lines or marks.
  const TEXT_CONTRAST = 4.5;
  const MARK_CONTRAST = 3;
  // How much of the accent is in the background of what is picked.
  const TINT = 0.14;
  // An accent closer than this to the panels would not be seen on them (see MaxColors.difference).
  const SMALLEST_DIFFERENCE = 0.13;
  const GOOD = { dark: '#2fbf71', light: '#14784a' };
  const DANGER = { dark: '#ff5c5c', light: '#c42b2b' };
  const WARNING = { dark: '#ffb84d', light: '#8f5600' };
  // The averages in a chart take the two of these that differ most from the other colours in it.
  const AVERAGES = ['#3987e5', '#9085e9', '#22b8b0', '#e06fb0', '#d9a429'];

  // An accent is one of the list or a colour of the player's own.
  function isKnown(key, value) {
    return LISTS[key].some((option) => option.id === value) || (key === 'accent' && isColor(value));
  }

  // Whatever was kept, by this or another version: what is not known becomes the original.
  function normalize(kept) {
    const appearance = {};
    for (const key of Object.keys(LISTS)) appearance[key] = kept && isKnown(key, kept[key]) ? kept[key] : DEFAULT[key];
    return appearance;
  }

  function chosen(appearance, key) {
    return LISTS[key].find((option) => option.id === appearance[key]);
  }

  function accentColor(appearance) {
    return isColor(appearance.accent) ? appearance.accent : chosen(appearance, 'accent').color;
  }

  // The accent as it is, unless it disappears: a pale grey on paper, or a dark colour of the player's own.
  function visibleAccent(appearance, background) {
    const accent = accentColor(appearance);
    return difference(accent, background) < SMALLEST_DIFFERENCE ? readable(accent, background, MARK_CONTRAST) : accent;
  }

  // The candidate that is farthest from its nearest neighbour among the colours taken.
  function mostDifferent(candidates, taken) {
    const distance = (candidate) => Math.min(...taken.map((color) => difference(candidate, color)));
    return candidates.reduce((best, candidate) => (distance(candidate) > distance(best) ? candidate : best));
  }

  function variables(appearance) {
    const surface = chosen(appearance, 'surface');
    const market = chosen(appearance, 'market')[surface.scheme];
    const font = chosen(appearance, 'font');
    const corners = chosen(appearance, 'corners');
    const density = chosen(appearance, 'density');
    const opacity = appearance.panels === 'glass' ? chosen(appearance, 'wallpaper').glass : 1;
    const { scale } = chosen(appearance, 'textSize');
    const { limit } = chosen(appearance, 'width');
    const { scheme, background, panel, raised, line, lineSoft, text } = surface;
    const isDark = scheme === 'dark';
    const accent = visibleAccent(appearance, raised);

    // Text has to read on the least favourable background there is: a card, plain or picked.
    const picked = mix(raised, accent, TINT);
    const hardest = contrast(text, picked) < contrast(text, raised) ? picked : raised;
    const onPage = (color) => readable(color, hardest, TEXT_CONTRAST);
    const accentText = onPage(accent);
    const up = onPage(market.up);
    const down = onPage(market.down);
    const averageShort = mostDifferent(AVERAGES, [accentText, up, down, text]);
    const averageLong = mostDifferent(AVERAGES, [accentText, up, down, text, averageShort]);

    return {
      '--auth-background': background,
      '--auth-panel': panel,
      '--auth-input-background': background,
      '--auth-border': line,
      '--auth-text': text,
      '--auth-text-muted': onPage(surface.textMuted),
      '--auth-text-secondary': onPage(surface.textFaint),
      '--auth-accent': accentText,
      '--auth-accent-glow': withOpacity(accent, TINT),
      '--auth-danger': onPage(DANGER[scheme]),
      '--auth-warning': onPage(WARNING[scheme]),
      '--auth-font-body': font.text,
      '--auth-font-title': font.title,
      '--auth-radius-small': corners.small + 'px',
      '--auth-radius': corners.medium + 'px',
      '--auth-radius-large': corners.large + 'px',
      '--look-radius-round': corners.round,
      '--look-wallpaper': MaxWallpapers.draw(appearance.wallpaper, { background, line, lineSoft, text, accent }),
      '--look-edge': MaxWallpapers.edge(appearance.wallpaper, { background }),
      '--look-veil': withOpacity(background, 0.8),
      '--look-scan-line': isDark ? 'rgba(0, 0, 0, 0.12)' : withOpacity(text, 0.03),
      '--look-panel': withOpacity(panel, opacity),
      '--look-panel-solid': panel,
      '--look-bar': mix(background, panel, 0.5),
      '--look-raised': raised,
      '--look-line': line,
      '--look-line-soft': lineSoft,
      '--look-line-strong': mix(line, text, 0.12),
      '--look-backdrop': isDark ? 'rgba(0, 0, 0, 0.72)' : 'rgba(30, 26, 22, 0.5)',
      '--look-accent-fill': accent,
      '--look-on-accent': textOn(accent),
      '--look-accent-line': withOpacity(accent, 0.5),
      '--look-accent-faint': withOpacity(accent, TINT / 2),
      '--look-up': up,
      '--look-on-up': textOn(up),
      '--look-up-glow': withOpacity(up, 0.16),
      '--look-down': down,
      '--look-on-down': textOn(down),
      '--look-down-glow': withOpacity(down, 0.16),
      '--look-good': onPage(GOOD[scheme]),
      '--look-order': readable('#6ea8fe', panel, MARK_CONTRAST),
      '--look-average-short': readable(averageShort, panel, MARK_CONTRAST),
      '--look-average-long': readable(averageLong, panel, MARK_CONTRAST),
      '--look-strong': String(font.strong),
      // Letters follow the size of the font too; columns only the size the player picked.
      '--look-text': String(Number((scale * font.size).toFixed(3))),
      '--look-scale': String(scale),
      '--look-gap': density.gap + 'px',
      '--look-row': density.row + 'px',
      '--look-pad': density.pad + 'px',
      '--look-width': limit ? Math.round(limit * scale) + 'px' : 'none',
    };
  }

  // Dresses one element and all inside it: a preview, or the whole page.
  function dress(element, appearance) {
    for (const [name, value] of Object.entries(variables(appearance))) element.style.setProperty(name, value);
  }

  function dressPage(appearance) {
    const root = document.documentElement;
    const { scheme, background } = chosen(appearance, 'surface');
    dress(root, appearance);
    Object.assign(root.dataset, { scheme, scanLines: appearance.scanLines, menu: appearance.menu, ticket: appearance.ticket });
    // Also fields, scroll bars and the bars of the phone around the page.
    root.style.colorScheme = scheme;
    document.querySelector('meta[name="color-scheme"]').content = scheme;
    document.querySelector('meta[name="theme-color"]').content = background;
  }

  // The ready-made look that is on, unless something of it was changed since.
  function lookOf(appearance) {
    return LOOKS.find(({ choices }) => Object.entries(choices).every(([key, value]) => appearance[key] === value));
  }

  function nameOf(appearance) {
    const look = lookOf(appearance);
    if (look) return look.name;
    return (isColor(appearance.accent) ? 'Your own color' : chosen(appearance, 'accent').name) + ' on ' + chosen(appearance, 'surface').name.toLowerCase();
  }

  // Any colours, with the font, wallpaper and corners of one look, so that these go together.
  function surprise(appearance, random = Math.random) {
    const pick = (list) => list[Math.floor(random() * list.length)];
    return {
      ...pick(LOOKS).choices,
      surface: pick(LISTS.surface.filter((option) => option.id !== appearance.surface)).id,
      accent: pick(LISTS.accent.filter((option) => option.id !== appearance.accent)).id,
    };
  }

  return { normalize, variables, dress, dressPage, accentColor, lookOf, nameOf, surprise };
})();
