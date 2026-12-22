/* ===== Formatting shared by Max's pages (max/js/format.js) =====
 *
 * Money, percentages and dates as the pages show them, in British English ("1 Jan",
 * "CHF 1,234.56"). No page access: plain functions.
 */

const MaxFormat = (() => {
  const MONTH_NAMES = ['JANUARY', 'FEBRUARY', 'MARCH', 'APRIL', 'MAY', 'JUNE', 'JULY', 'AUGUST', 'SEPTEMBER', 'OCTOBER', 'NOVEMBER', 'DECEMBER'];

  // The user's own calendar day, 'YYYY-MM-DD'.
  function localToday() {
    const now = new Date();
    return now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0') + '-' + String(now.getDate()).padStart(2, '0');
  }

  const moneyFormats = new Map();

  // Smallest amount that does not round to zero.
  function smallestShown(cents) {
    return cents ? 0.005 : 0.5;
  }

  // "CHF 1,234.56", "€1,234.56", "¥1,235"; a code Intl does not know: "XYZ 1,234.56".
  // { cents: false }: rounded to whole units, "CHF 1,235".
  function money(amount, currency, { cents = true } = {}) {
    const key = currency + (cents ? '' : ' without cents');
    if (!moneyFormats.has(key)) {
      const digits = cents ? {} : { minimumFractionDigits: 0, maximumFractionDigits: 0 };
      try {
        moneyFormats.set(key, new Intl.NumberFormat('en-GB', { style: 'currency', currency, currencyDisplay: 'narrowSymbol', ...digits }));
      } catch (error) {
        const plain = new Intl.NumberFormat('en-GB', cents ? { minimumFractionDigits: 2, maximumFractionDigits: 2 } : { maximumFractionDigits: 0 });
        moneyFormats.set(key, { format: (value) => currency + ' ' + plain.format(value) });
      }
    }
    // No "-0.00" for an amount that rounds to zero.
    return moneyFormats.get(key).format(Math.abs(amount) < smallestShown(cents) ? 0 : amount);
  }

  // A plus sign before an amount that does not round to zero.
  function signedMoney(amount, currency, { cents = true } = {}) {
    return (amount >= smallestShown(cents) ? '+' : '') + money(amount, currency, { cents });
  }

  // One decimal at most; never "-0%" (`|| 0` turns -0 into 0).
  function percent(value) {
    return (Math.round(value * 10) / 10 || 0).toLocaleString('en-GB') + '%';
  }

  function signedPercent(value) {
    return (Math.round(value * 10) / 10 > 0 ? '+' : '') + percent(value);
  }

  // A change between two percentages, in points: "+2.5 PTS", "-5 PTS", "0 PTS".
  function signedPoints(value) {
    const rounded = Math.round(value * 10) / 10 || 0;
    return (rounded > 0 ? '+' : '') + rounded.toLocaleString('en-GB') + ' PTS';
  }

  // "25 Dec", or "25 Dec 2025" with its year. Three letters for every month: browsers write
  // "Sept", the charts "SEP".
  function shortDate(date, withYear) {
    const options = withYear ? { day: 'numeric', month: 'short', year: 'numeric' } : { day: 'numeric', month: 'short' };
    return new Date(date + 'T00:00:00').toLocaleDateString('en-GB', options).replace('Sept', 'Sep');
  }

  // "25 Dec" this year, "25 Dec 2025" another year.
  function dayLabel(date, today) {
    return shortDate(date, date.substring(0, 4) !== today.substring(0, 4));
  }

  // "1 Jan – 18 Dec 2026"; across two years: "1 Oct 2025 – 18 Jan 2026".
  function rangeLabel(startDate, endDate) {
    return shortDate(startDate, startDate.substring(0, 4) !== endDate.substring(0, 4)) + ' – ' + shortDate(endDate, true);
  }

  // 1 to 12: "JANUARY" to "DECEMBER".
  function monthName(monthNumber) {
    return MONTH_NAMES[monthNumber - 1];
  }

  return { MONTH_NAMES, localToday, smallestShown, money, signedMoney, percent, signedPercent, signedPoints, shortDate, dayLabel, rangeLabel, monthName };
})();
