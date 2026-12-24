/* ===== What is painted behind the page (max/js/wallpapers.js) =====
 *
 * Each wallpaper is a function of the colours of the look and answers the layers of a CSS
 * background. All of it is drawn here: no image files, and every wallpaper follows the look.
 *
 * colors: { background, line, lineSoft, text, accent }
 */

const MaxWallpapers = (() => {
  const { mix, withOpacity } = MaxColors;

  // Left edge, width and height of the houses, in a picture 720 wide and 220 high that repeats.
  const FAR_HOUSES = [[0, 58, 96], [58, 40, 140], [98, 66, 112], [164, 34, 176], [198, 74, 104], [272, 46, 150], [318, 80, 118], [398, 30, 190], [428, 62, 126], [490, 48, 160], [538, 70, 100], [608, 36, 172], [644, 76, 122]];
  const NEAR_HOUSES = [[14, 52, 62], [78, 64, 88], [156, 44, 54], [214, 58, 98], [288, 70, 66], [372, 42, 106], [430, 76, 58], [520, 50, 92], [584, 66, 70], [662, 44, 84]];
  // Middle, wick from and to, body from and to, in a picture 320 wide and 200 high that repeats.
  const CANDLES = [[20, 96, 168, 112, 152, true], [60, 70, 140, 84, 118, true], [100, 78, 128, 88, 116, false], [140, 48, 122, 60, 104, true], [180, 24, 92, 38, 72, true], [220, 34, 106, 44, 90, false], [260, 66, 134, 82, 122, false], [300, 88, 158, 100, 140, true]];
  // Place in percent, size and distance in pixels, in the accent.
  const STARS = [[20, 30, 1.6, 263, false], [70, 15, 1.2, 191, false], [45, 70, 1.8, 347, true], [85, 60, 1.2, 229, false], [10, 85, 1.4, 311, false], [60, 92, 1.4, 419, true], [33, 48, 2.2, 557, false]];

  function picture(width, height, content) {
    return 'url("data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="' + width + '" height="' + height + '">' + content + '</svg>') + '")';
  }

  function box(x, y, width, height, color) {
    return '<rect x="' + x + '" y="' + y + '" width="' + width + '" height="' + height + '" fill="' + color + '"/>';
  }

  function glowOnTop({ background, accent }) {
    return 'radial-gradient(ellipse at 50% 0%, ' + mix(background, accent, 0.16) + ' 0%, ' + mix(background, accent, 0.055) + ' 35%, ' + background + ' 75%)';
  }

  function skyline(colors) {
    const { background, text, accent } = colors;
    const height = 220;
    const houses = (list, color) => list.map(([x, width, tall]) => box(x, height - tall, width, tall, color)).join('');
    // Every house near has the same grid of windows, of which a few are lit.
    const windows = NEAR_HOUSES.map(([x, width, tall], house) => {
      let lit = '';
      for (let row = 0; row * 12 + 20 < tall; row++) {
        for (let column = 0; column * 11 + 14 < width; column++) {
          if ((house * 5 + row * 3 + column * 7) % 4 === 0) lit += box(x + 6 + column * 11, height - tall + 9 + row * 12, 4, 5, mix(background, accent, 0.5));
        }
      }
      return lit;
    }).join('');
    return picture(720, height, houses(FAR_HOUSES, mix(background, text, 0.05)) + houses(NEAR_HOUSES, mix(background, text, 0.1)) + windows) + ' 0 100% repeat-x, ' + glowOnTop(colors);
  }

  // One star per layer, each repeating at a distance of its own, so that no pattern shows.
  function stars({ text, accent }) {
    return STARS.map(([x, y, size, distance, isAccent]) => 'radial-gradient(' + size + 'px ' + size + 'px at ' + x + '% ' + y + '%, ' + withOpacity(isAccent ? accent : text, 0.8) + ' 40%, transparent) 0 0 / ' + distance + 'px ' + distance + 'px').join(', ');
  }

  function candles({ background, text, accent }) {
    return picture(320, 200, CANDLES.map(([middle, high, low, top, bottom, isUp]) => {
      const color = isUp ? mix(background, accent, 0.2) : mix(background, text, 0.1);
      return box(middle - 1, high, 2, low - high, color) + box(middle - 8, top, 16, bottom - top, color);
    }).join('')) + ' 50% 100%';
  }

  const DRAWN = {
    plain: () => 'none',
    spotlight: glowOnTop,
    glow: ({ accent }) => 'radial-gradient(60% 50% at 80% 0%, ' + withOpacity(accent, 0.24) + ', transparent 70%), radial-gradient(45% 45% at 10% 100%, ' + withOpacity(accent, 0.14) + ', transparent 70%)',
    aurora: ({ accent }) => [
      'radial-gradient(70% 34% at 22% 18%, ' + withOpacity(accent, 0.3) + ', transparent 72%)',
      'radial-gradient(60% 30% at 74% 30%, ' + withOpacity('#2ee6a0', 0.2) + ', transparent 72%)',
      'radial-gradient(52% 44% at 92% 84%, ' + withOpacity('#34a0ff', 0.22) + ', transparent 72%)',
      'radial-gradient(50% 36% at 30% 92%, ' + withOpacity('#a05cff', 0.2) + ', transparent 72%)',
    ].join(', '),
    sunset: () => 'linear-gradient(190deg, ' + withOpacity('#6a4cff', 0.26) + ', ' + withOpacity('#ff5f8f', 0.24) + ' 45%, ' + withOpacity('#ffb13d', 0.24) + ' 78%, transparent)',
    waves: ({ accent }) => 'repeating-radial-gradient(circle at 50% 130%, transparent 0 38px, ' + withOpacity(accent, 0.15) + ' 39px 41px, transparent 42px 44px)',
    dots: ({ line }) => 'radial-gradient(' + line + ' 1.2px, transparent 1.6px) 0 0 / 22px 22px',
    grid: ({ lineSoft }) => 'linear-gradient(' + lineSoft + ' 1px, transparent 1px) 0 0 / 34px 34px, linear-gradient(90deg, ' + lineSoft + ' 1px, transparent 1px) 0 0 / 34px 34px',
    ruled: ({ line }) => 'repeating-linear-gradient(transparent 0 31px, ' + line + ' 31px 32px)',
    stars,
    skyline,
    candles,
  };

  function draw(id, colors) {
    return DRAWN[id](colors);
  }

  // Beside a page the browser keeps a strip for the scroll bar, where only a plain colour can be:
  // one close to what the wallpaper has at its right edge.
  function edge(id, { background }) {
    return id === 'sunset' ? mix(background, '#ff6f86', 0.22) : background;
  }

  return { draw, edge, ids: Object.keys(DRAWN) };
})();
