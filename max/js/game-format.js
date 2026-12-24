/* ===== How the game writes numbers and dates (max/js/game-format.js) =====
 *
 * Money carries its currency code ("USD 1,234.56"), not a sign: the game trades in a dozen
 * currencies and five of them are written "$". No page access: plain functions.
 *
 * The settings (js/preferences.js) may ask for other signs in numbers, or for no cents.
 */

const GameFormat = (() => {
  const WITHOUT_CENTS = new Set(['JPY', 'KRW']);

  function number(value, mostDecimals = 2, leastDecimals = mostDecimals) {
    // No "-0.00" for a number that rounds to zero.
    return MaxFormat.number(Math.abs(value) < 0.5 / 10 ** mostDecimals ? 0 : value, { maximumFractionDigits: mostDecimals, minimumFractionDigits: leastDecimals });
  }

  // From 10,000 on without cents.
  function decimalsOf(amount, currency) {
    return WITHOUT_CENTS.has(currency) || Math.abs(amount) >= 10000 || !MaxFormat.showsCents(true) ? 0 : 2;
  }

  // An amount without the code of its currency.
  function amountOf(amount, currency) {
    return number(amount, decimalsOf(amount, currency));
  }

  // "USD 1,234.56". { sign: true }: a plus before gains. { cents: false }: rounded.
  function money(amount, currency, { sign = false, cents = true } = {}) {
    const decimals = cents ? decimalsOf(amount, currency) : 0;
    const isZero = Math.abs(amount) < 0.5 / 10 ** decimals;
    return (isZero ? '' : amount < 0 ? '-' : sign ? '+' : '') + currency + ' ' + number(Math.abs(amount), decimals);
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
  function share(value, mostDecimals = 2, leastDecimals = mostDecimals) {
    return number(value * 100, mostDecimals, leastDecimals) + '%';
  }

  function signedShare(value, decimals = 2) {
    const text = share(value, decimals);
    return (value > 0 && /[1-9]/.test(text) ? '+' : '') + text;
  }

  // The server writes its texts in one style: "Bought 2.5 VT at USD 1,103.07, costs USD 4.00".
  // Here its numbers follow the settings.
  const UNITS_IN_TEXT = /\b(Bought|Sold|Sold short|Covered|buy|sell|short|cover|Dividend of|Dividend owed on|broker:|Expired:|worthless:) (\d[\d,]*(?:\.\d+)?)(?= )/g;
  // The server writes money with two decimals at least; "IBM 21 Jan" is an option.
  const MONEY_IN_TEXT = /(\b(?:at|limit|stop) )?\b([A-Z]{3}) (\d[\d,]*\.\d{2,})/g;
  const valueOf = (text) => Number(text.replace(/,/g, ''));

  function serverText(text) {
    return text
      .replace(UNITS_IN_TEXT, (all, verb, count) => verb + ' ' + units(valueOf(count)))
      .replace(MONEY_IN_TEXT, (all, isPrice, currency, amount) => (isPrice ? isPrice + currency + ' ' + price(valueOf(amount)) : money(valueOf(amount), currency)));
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
    return Math.round(value * 10) === 10 ? '1 year' : number(value, 1) + ' years';
  }

  return { number, amountOf, money, axisMoney, price, units, share, signedShare, serverText, tone, day, years };
})();
