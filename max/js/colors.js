/* ===== Colour arithmetic (max/js/colors.js) =====
 *
 * On colours written as "#rrggbb": mixing, contrast (WCAG 2) and the difference the eye sees
 * (OKLab). Nothing here knows the page.
 */

const MaxColors = (() => {
  const BLACK = '#000000';
  const WHITE = '#ffffff';
  // Backgrounds brighter than this read better with dark text.
  const MIDDLE_LUMINANCE = 0.18;

  function isColor(value) {
    return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);
  }

  function channels(color) {
    return [1, 3, 5].map((start) => parseInt(color.substring(start, start + 2), 16));
  }

  // share 0 keeps the colour, 1 gives the other one.
  function mix(color, other, share) {
    const others = channels(other);
    return '#' + channels(color).map((channel, index) => Math.round(channel + (others[index] - channel) * share).toString(16).padStart(2, '0')).join('');
  }

  function withOpacity(color, opacity) {
    return 'rgba(' + channels(color).join(', ') + ', ' + opacity + ')';
  }

  // Red, green and blue as amounts of light, from 0 to 1.
  function light(color) {
    return channels(color).map((channel) => {
      const value = channel / 255;
      return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    });
  }

  function luminance(color) {
    const [red, green, blue] = light(color);
    return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
  }

  // From 1 (the same) to 21 (black on white).
  function contrast(first, second) {
    const [darker, lighter] = [luminance(first), luminance(second)].sort((one, other) => one - other);
    return (lighter + 0.05) / (darker + 0.05);
  }

  // The colour itself, or as much darker or lighter as it takes to read on the background.
  function readable(color, background, smallestContrast) {
    const target = luminance(background) > MIDDLE_LUMINANCE ? BLACK : WHITE;
    for (let step = 0; step < 20; step++) {
      const candidate = mix(color, target, step / 20);
      if (contrast(candidate, background) >= smallestContrast) return candidate;
    }
    return target;
  }

  // Black or white, whichever reads better on the background.
  function textOn(background) {
    return contrast(BLACK, background) >= contrast(WHITE, background) ? BLACK : WHITE;
  }

  function lab(color) {
    const [red, green, blue] = light(color);
    const long = Math.cbrt(0.4122214708 * red + 0.5363325363 * green + 0.0514459929 * blue);
    const medium = Math.cbrt(0.2119034982 * red + 0.6806995451 * green + 0.1073969566 * blue);
    const short = Math.cbrt(0.0883024619 * red + 0.2817188376 * green + 0.6299787005 * blue);
    return [
      0.2104542553 * long + 0.793617785 * medium - 0.0040720468 * short,
      1.9779984951 * long - 2.428592205 * medium + 0.4505937099 * short,
      0.0259040371 * long + 0.7827717662 * medium - 0.808675766 * short,
    ];
  }

  // How different two colours look: about 0.02 is just visible, black and white are 1 apart.
  function difference(first, second) {
    const others = lab(second);
    return Math.hypot(...lab(first).map((value, index) => value - others[index]));
  }

  return { isColor, mix, withOpacity, contrast, readable, textOn, difference };
})();
