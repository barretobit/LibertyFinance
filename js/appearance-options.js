/* ===== What can be chosen for a look (js/appearance-options.js) =====
 *
 * Plain lists, the same for the account and for the game. An appearance is an object with one id per
 * list, for example { surface: 'ocean', … }: js/appearance.js turns it into colours, fonts and sizes.
 * js/preferences.js keeps what somebody picked; js/preference-choices.js shows the lists.
 */

const MaxAppearanceOptions = (() => {
  // Fonts that come with phones and computers, so nothing is loaded from anywhere.
  const SYSTEM_FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';
  // The newest ones of Windows and of Apple, which have letters drawn for small and for large sizes.
  const NEW_TEXT_FONT = '"Segoe UI Variable Text", "SF Pro Text", ' + SYSTEM_FONT;
  const NEW_TITLE_FONT = '"Segoe UI Variable Display", "SF Pro Display", ' + SYSTEM_FONT;
  // The two fonts of css/app.css.
  const TITLE_FONT = '"Oswald", Arial, sans-serif';
  const TEXT_FONT = '"Share Tech Mono", ui-monospace, Menlo, Consolas, monospace';

  // colors: background, panel, raised (buttons, cards), line, soft line, text, muted text, faint text.
  function surface(id, name, scheme, colors) {
    const [background, panel, raised, line, lineSoft, text, textMuted, textFaint] = colors;
    return { id, name, scheme, background, panel, raised, line, lineSoft, text, textMuted, textFaint };
  }

  const SURFACES = [
    surface('onyx', 'Onyx', 'dark', ['#060908', '#0e1311', '#161d1a', '#28332f', '#1a2320', '#edf4f1', '#a5b4ae', '#8b9b95']),
    surface('vault', 'Vault', 'dark', ['#050505', '#0a0a0a', '#121110', '#26231c', '#191713', '#d0d0d0', '#999999', '#888888']),
    surface('midnight', 'Midnight', 'dark', ['#050507', '#101012', '#18181b', '#29292e', '#1b1b1f', '#edeef2', '#a0a5b1', '#868b98']),
    surface('charcoal', 'Charcoal', 'dark', ['#131418', '#1a1c20', '#23252b', '#353841', '#25272d', '#e8eaf0', '#b0b5c1', '#9ba0ad']),
    surface('ocean', 'Deep Ocean', 'dark', ['#07131f', '#0d1d2e', '#14283d', '#234058', '#152b41', '#e2eefa', '#9db5cc', '#87a1ba']),
    surface('nord', 'Nordic', 'dark', ['#1f242e', '#272d38', '#303745', '#465064', '#343b49', '#eceff4', '#bcc6d6', '#a5b0c3']),
    surface('vampire', 'Vampire', 'dark', ['#181922', '#1f202b', '#292b39', '#404358', '#2b2d3a', '#f8f8f2', '#b6b9d0', '#9da1bd']),
    surface('forest', 'Night Forest', 'dark', ['#0b1410', '#121e18', '#1a2a22', '#2b4337', '#1a2b23', '#e4f0e8', '#a3bcae', '#8ba697']),
    surface('espresso', 'Espresso', 'dark', ['#17110d', '#211913', '#2c221a', '#43352a', '#2d2219', '#f3e9de', '#c4b19e', '#ab9886']),
    surface('burgundy', 'Burgundy', 'dark', ['#16080c', '#211016', '#2e171f', '#482531', '#2f1820', '#f7e6ea', '#cba7b1', '#b38c97']),
    surface('synthwave', 'Synthwave', 'dark', ['#160b2e', '#20113f', '#2b1953', '#47307c', '#2d1a55', '#f7eaff', '#c4aee4', '#ac96cf']),
    surface('terminal', 'Terminal', 'dark', ['#000800', '#041004', '#0a1c0a', '#174017', '#0b200b', '#c8ffc8', '#7dcf7d', '#62ad62']),
    surface('contrast', 'High Contrast', 'dark', ['#000000', '#000000', '#1c1c1c', '#8a8a8a', '#5c5c5c', '#ffffff', '#e0e0e0', '#cccccc']),
    surface('porcelain', 'Porcelain', 'light', ['#eff4f1', '#ffffff', '#e7eeea', '#c9d6d0', '#dfe8e3', '#101a16', '#46564f', '#55655e']),
    surface('paper', 'Paper', 'light', ['#f3f3f5', '#ffffff', '#ebecef', '#d0d3da', '#e6e7eb', '#1b1d22', '#50555f', '#5f646f']),
    surface('cream', 'Cream', 'light', ['#f5eedf', '#fdf9f0', '#eee5d3', '#d6c8ac', '#e9dfcb', '#3a2f22', '#625544', '#6d5f4c']),
    surface('salmon', 'Salmon Press', 'light', ['#fbe4d2', '#fff1e5', '#f5d9c4', '#dfbda5', '#f0d6c3', '#33302e', '#5c524b', '#665b53']),
    surface('blossom', 'Blossom', 'light', ['#fbebef', '#fffafb', '#f7e0e6', '#e4bcc7', '#f3dbe2', '#40222c', '#6f4b57', '#7c5663']),
    surface('mint', 'Fresh Mint', 'light', ['#e6f3ec', '#fbfefc', '#dcece3', '#b5d3c2', '#d8e9df', '#17322a', '#436155', '#4f6d61']),
    surface('sky', 'Clear Sky', 'light', ['#e6f0fa', '#fbfdff', '#dbe8f5', '#b3cbe4', '#d7e4f2', '#152a3f', '#415a75', '#4e6781']),
  ];

  // In the order of the rainbow.
  const ACCENTS = [
    { id: 'wine', name: 'Wine', color: '#a83252' },
    { id: 'ruby', name: 'Ruby', color: '#ff3366' },
    { id: 'crimson', name: 'Crimson', color: '#f9425a' },
    { id: 'scarlet', name: 'Scarlet', color: '#ff4438' },
    { id: 'coral', name: 'Coral', color: '#ff6b5b' },
    { id: 'terracotta', name: 'Terracotta', color: '#e0703f' },
    { id: 'copper', name: 'Copper', color: '#e08a5b' },
    { id: 'tangerine', name: 'Tangerine', color: '#ff8c3d' },
    { id: 'bronze', name: 'Bronze', color: '#cc9a4a' },
    { id: 'amber', name: 'Amber', color: '#ffb000' },
    { id: 'gold', name: 'Gold', color: '#ffd60a' },
    { id: 'olive', name: 'Olive', color: '#b8b23f' },
    { id: 'lime', name: 'Lime', color: '#a8e02f' },
    { id: 'forest', name: 'Forest', color: '#52c25b' },
    { id: 'liberty', name: 'Liberty', color: '#33ff33' },
    { id: 'neon', name: 'Neon', color: '#3ff58a' },
    { id: 'mint', name: 'Mint', color: '#3ddc97' },
    { id: 'emerald', name: 'Emerald', color: '#2ee6a0' },
    { id: 'turquoise', name: 'Turquoise', color: '#22d3c9' },
    { id: 'cyan', name: 'Cyan', color: '#22e2e2' },
    { id: 'sky', name: 'Sky', color: '#34d0ff' },
    { id: 'steel', name: 'Steel', color: '#6fa3c9' },
    { id: 'cerulean', name: 'Cerulean', color: '#3399ff' },
    { id: 'cobalt', name: 'Cobalt', color: '#4361ee' },
    { id: 'indigo', name: 'Indigo', color: '#7c8cff' },
    { id: 'violet', name: 'Violet', color: '#b083ff' },
    { id: 'lavender', name: 'Lavender', color: '#c8a2ff' },
    { id: 'plum', name: 'Plum', color: '#a855d6' },
    { id: 'orchid', name: 'Orchid', color: '#d770e0' },
    { id: 'fuchsia', name: 'Fuchsia', color: '#ff4fc0' },
    { id: 'rose', name: 'Rose', color: '#ff5fa8' },
    { id: 'graphite', name: 'Graphite', color: '#c4c9d4' },
  ];

  // The colours of gains and losses, on dark and on light panels.
  const MARKETS = [
    { id: 'classic', name: 'Green and Red', dark: { up: '#2fbf71', down: '#ff5c5c' }, light: { up: '#14784a', down: '#c42b2b' } },
    { id: 'clear', name: 'Blue and Orange', title: 'Easy to tell apart for color-blind eyes', dark: { up: '#4aa8ff', down: '#ff9142' }, light: { up: '#1f66b8', down: '#a84c08' } },
    { id: 'asia', name: 'Red and Green', title: 'Red rises, as in Tokyo and Shanghai', dark: { up: '#ff5c5c', down: '#2fbf71' }, light: { up: '#c42b2b', down: '#14784a' } },
  ];

  // size: some fonts run wider than others at the same size. strong: Terminal has one weight only.
  const FONTS = [
    { id: 'terminal', name: 'Terminal', text: TEXT_FONT, title: TITLE_FONT, size: 1, strong: 400 },
    { id: 'modern', name: 'Modern', text: NEW_TEXT_FONT, title: NEW_TITLE_FONT, size: 1, strong: 600 },
    { id: 'headline', name: 'Headline', text: SYSTEM_FONT, title: TITLE_FONT, size: 1, strong: 600 },
    { id: 'system', name: 'System', text: SYSTEM_FONT, title: SYSTEM_FONT, size: 1, strong: 600 },
    { id: 'humanist', name: 'Humanist', text: 'Seravek, "Gill Sans Nova", "Gill Sans", Calibri, Ubuntu, "DejaVu Sans", sans-serif', size: 1.05, strong: 600 },
    { id: 'geometric', name: 'Geometric', text: '"Avenir Next", Futura, "Century Gothic", "URW Gothic", sans-serif', size: 0.94, strong: 600 },
    { id: 'rounded', name: 'Rounded', text: 'ui-rounded, "Hiragino Maru Gothic ProN", Quicksand, Comfortaa, "Arial Rounded MT Bold", "Trebuchet MS", sans-serif', size: 0.96, strong: 600 },
    { id: 'serif', name: 'Serif', text: '"Iowan Old Style", "Palatino Linotype", Palatino, "URW Palladio L", Georgia, serif', size: 1.02, strong: 600 },
    { id: 'slab', name: 'Slab', text: 'Rockwell, "Rockwell Nova", "Roboto Slab", "Sitka Text", "DejaVu Serif", serif', size: 0.98, strong: 600 },
    { id: 'mono', name: 'Mono', text: '"Cascadia Code", "SF Mono", ui-monospace, Consolas, "Roboto Mono", monospace', size: 0.94, strong: 600 },
    { id: 'handwritten', name: 'Handwritten', text: '"Segoe Print", "Bradley Hand", Noteworthy, "Comic Sans MS", cursive', size: 0.88, strong: 600 },
  ].map((font) => ({ title: font.text, ...font }));

  const TEXT_SIZES = [
    { id: 'small', name: 'S', title: 'Small', scale: 0.92 },
    { id: 'medium', name: 'M', title: 'Medium', scale: 1 },
    { id: 'large', name: 'L', title: 'Large', scale: 1.1 },
    { id: 'extra-large', name: 'XL', title: 'Extra large', scale: 1.2 },
  ];

  // Drawn by js/wallpapers.js. glass: how opaque a glass panel is over it. Shapes and lines behind
  // the text disturb, soft light does not.
  const SOFT = 0.72;
  const SHARP = 0.88;
  const WALLPAPERS = [
    { id: 'plain', name: 'Plain', glass: SOFT }, { id: 'spotlight', name: 'Spotlight', glass: SOFT }, { id: 'glow', name: 'Glow', glass: SOFT }, { id: 'skyline', name: 'Skyline', glass: SHARP },
    { id: 'candles', name: 'Candles', glass: SHARP }, { id: 'aurora', name: 'Aurora', glass: SOFT }, { id: 'sunset', name: 'Sunset', glass: SOFT }, { id: 'waves', name: 'Waves', glass: SHARP },
    { id: 'stars', name: 'Stars', glass: SHARP }, { id: 'dots', name: 'Dots', glass: SHARP }, { id: 'grid', name: 'Grid', glass: SHARP }, { id: 'ruled', name: 'Ruled', glass: SHARP },
  ];

  const PANELS = [
    { id: 'solid', name: 'Solid' },
    { id: 'glass', name: 'Glass', title: 'The wallpaper shines through' },
  ];

  // In pixels: between panels, above and below a row, inside a panel.
  const DENSITIES = [
    { id: 'compact', name: 'Compact', gap: 6, row: 5, pad: 11 },
    { id: 'cozy', name: 'Cozy', gap: 10, row: 8, pad: 16 },
    { id: 'roomy', name: 'Roomy', gap: 16, row: 11, pad: 22 },
  ];

  // In pixels: buttons and fields, panels, windows. round: the corners of the round buttons.
  const CORNERS = [
    { id: 'sharp', name: 'Sharp', small: 0, medium: 2, large: 3, round: '0' },
    { id: 'soft', name: 'Soft', small: 5, medium: 8, large: 12, round: '10px' },
    { id: 'round', name: 'Round', small: 9, medium: 12, large: 18, round: '50%' },
  ];

  const SCAN_LINES = [{ id: 'on', name: 'On' }, { id: 'off', name: 'Off' }];
  const MENUS = [{ id: 'top', name: 'On top' }, { id: 'side', name: 'At the side' }];
  // Where the game has its order ticket.
  const TICKETS = [{ id: 'right', name: 'Right' }, { id: 'left', name: 'Left' }];
  // In pixels at the medium text size.
  const WIDTHS = [{ id: 'narrow', name: 'Narrow', limit: 1240 }, { id: 'wide', name: 'Wide', limit: 1680 }, { id: 'full', name: 'Full', limit: null }];

  const LISTS = {
    surface: SURFACES, accent: ACCENTS, market: MARKETS, font: FONTS, textSize: TEXT_SIZES, wallpaper: WALLPAPERS, panels: PANELS,
    density: DENSITIES, corners: CORNERS, scanLines: SCAN_LINES, menu: MENUS, ticket: TICKETS, width: WIDTHS,
  };

  // Ready-made looks, as preferences. A look sets these; the rest is about how somebody reads and works,
  // and stays as it is. The first three have a dark and a light side, so the theme stays too.
  const house = (id, name, choices) => ({ id, name, choices });
  const look = (id, name, surfaceId, accent, font, wallpaper, panels, corners, scanLines = 'off') => {
    const { scheme } = SURFACES.find((option) => option.id === surfaceId);
    return { id, name, choices: { theme: scheme, [scheme + 'Surface']: surfaceId, accent, font, wallpaper, panels, corners, scanLines, letters: 'sentence' } };
  };
  const LOOKS = [
    house('liberty', 'Liberty', { darkSurface: 'onyx', lightSurface: 'porcelain', accent: 'neon', font: 'modern', wallpaper: 'glow', panels: 'glass', corners: 'round', scanLines: 'off', letters: 'sentence' }),
    house('vaulty', 'Vaulty', { darkSurface: 'vault', lightSurface: 'cream', accent: 'amber', font: 'terminal', wallpaper: 'spotlight', panels: 'solid', corners: 'round', scanLines: 'on', letters: 'capitals' }),
    // As Max looked until version 2.33.
    house('classic', 'Classic', { darkSurface: 'vault', lightSurface: 'mint', accent: 'liberty', font: 'terminal', wallpaper: 'spotlight', panels: 'solid', corners: 'round', scanLines: 'on', letters: 'capitals' }),
    look('mainframe', 'Mainframe', 'terminal', 'liberty', 'terminal', 'grid', 'solid', 'sharp', 'on'),
    look('trading-floor', 'Trading Floor', 'midnight', 'tangerine', 'headline', 'candles', 'glass', 'sharp'),
    look('night-city', 'Night City', 'vampire', 'gold', 'headline', 'skyline', 'glass', 'soft'),
    look('private-bank', 'Private Bank', 'forest', 'bronze', 'serif', 'spotlight', 'solid', 'soft'),
    look('cigar-lounge', 'Cigar Lounge', 'burgundy', 'gold', 'serif', 'glow', 'glass', 'soft'),
    look('miami', 'Miami', 'synthwave', 'fuchsia', 'geometric', 'sunset', 'glass', 'round', 'on'),
    look('fjord', 'Fjord', 'nord', 'cyan', 'humanist', 'waves', 'glass', 'soft'),
    look('northern-lights', 'Northern Lights', 'ocean', 'emerald', 'system', 'aurora', 'glass', 'round'),
    look('moon-base', 'Moon Base', 'midnight', 'sky', 'mono', 'stars', 'glass', 'soft'),
    look('coffee-house', 'Coffee House', 'espresso', 'copper', 'rounded', 'glow', 'solid', 'round'),
    look('clear-view', 'Clear View', 'contrast', 'gold', 'system', 'plain', 'solid', 'soft'),
    look('head-office', 'Head Office', 'paper', 'cobalt', 'system', 'plain', 'solid', 'soft'),
    look('morning-paper', 'Morning Paper', 'salmon', 'wine', 'serif', 'plain', 'solid', 'sharp'),
    look('notebook', 'Notebook', 'cream', 'terracotta', 'handwritten', 'ruled', 'solid', 'soft'),
    look('cherry-blossom', 'Cherry Blossom', 'blossom', 'rose', 'rounded', 'glow', 'glass', 'round'),
    look('riviera', 'Riviera', 'sky', 'cerulean', 'geometric', 'waves', 'glass', 'round'),
    look('greenhouse', 'Greenhouse', 'mint', 'forest', 'slab', 'dots', 'solid', 'soft'),
  ];

  // In the language of the page; the title of a font is no text and has no translation. The order
  // ticket is in the game only, which is in English.
  [...Object.values(LISTS).filter((list) => list !== TICKETS), LOOKS].flat().forEach((option) => {
    option.name = MaxLanguage.translate(option.name);
    if (option.title) option.title = MaxLanguage.translate(option.title);
  });

  return { LISTS, LOOKS };
})();
