/* ===== How the game writes numbers and dates (max/js/game-format.js) =====
 *
 * Money carries its currency code ("USD 1,234.56"), not a sign: the game trades in a dozen
 * currencies and five of them are written "$". No page access: plain functions.
 */

const GameFormat = (() => {
  const WITHOUT_CENTS = new Set(['JPY', 'KRW']);
  const formats = new Map();

  function number(value, mostDecimals = 2, leastDecimals = mostDecimals) {
    const key = mostDecimals + '/' + leastDecimals;
    if (!formats.has(key)) formats.set(key, new Intl.NumberFormat('en-GB', { maximumFractionDigits: mostDecimals, minimumFractionDigits: leastDecimals }));
    // No "-0.00" for a number that rounds to zero.
    return formats.get(key).format(Math.abs(value) < 0.5 / 10 ** mostDecimals ? 0 : value);
  }

  // An amount of a currency without its code: from 10,000 on without cents.
  function amountOf(amount, currency) {
    return number(amount, WITHOUT_CENTS.has(currency) || Math.abs(amount) >= 10000 ? 0 : 2);
  }

  // "USD 1,234.56". { sign: true }: a plus before gains.
  function money(amount, currency, { sign = false } = {}) {
    const text = amountOf(Math.abs(amount), currency);
    const isZero = Number(text.replace(/,/g, '')) === 0;
    return (isZero ? '' : amount < 0 ? '-' : sign ? '+' : '') + currency + ' ' + text;
  }

  // For the axis of a wealth chart: enough digits to tell close values apart.
  function axisMoney(value) {
    return Math.abs(value) >= 1e6 ? number(value / 1e6, 3, 2) + 'M' : number(value, 0);
  }

  // A price as traded: more digits when it is small.
  function price(value) {
    const size = Math.abs(value);
    return number(value, size >= 1 ? 2 : size >= 0.01 ? 4 : 7, size >= 1 ? 2 : 4);
  }

  // Units of a share or a coin, without zeros at the end.
  function units(value) {
    return number(value, 8, 0);
  }

  // 0.1234 is "12.34%".
  function share(value, decimals = 2) {
    return number(value * 100, decimals) + '%';
  }

  function signedShare(value, decimals = 2) {
    const text = share(value, decimals);
    return (value > 0 && /[1-9]/.test(text) ? '+' : '') + text;
  }

  // For the colour of a number: 'up', 'down' or 'flat'.
  function tone(value, smallest = 0.000005) {
    if (value === null || value === undefined || Math.abs(value) < smallest) return 'flat';
    return value > 0 ? 'up' : 'down';
  }

  // '2026-12-24' as "24 Dec 2026".
  function day(date, withYear = true) {
    return MaxFormat.shortDate(date.substring(0, 10), withYear);
  }

  // Years of living costs: "8.4 years", "1 year", "5 months" below one year.
  function years(value) {
    if (Math.abs(value) < 0.95) {
      const months = Math.round(value * 12);
      return months + (Math.abs(months) === 1 ? ' month' : ' months');
    }
    const text = number(value, 1);
    return text === '1.0' ? '1 year' : text + ' years';
  }

  return { number, amountOf, money, axisMoney, price, units, share, signedShare, tone, day, years };
})();
