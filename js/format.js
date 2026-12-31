/* ===== Formatting shared by Max's pages (js/format.js) =====
 *
 * Money, percentages and dates as the pages show them, in British English ("1 Jan",
 * "CHF 1,234.56") or, for the names of the months, in the language of the page. Plain functions; only showLargeMoney() writes to the page.
 *
 * The preferences (js/preferences.js) may ask for other signs in numbers
 * ("CHF 1’234.56") or for no cents, so a page must write its numbers through here.
 */

const MaxFormat = (() => {
  const { translate, capitalized, locale } = MaxLanguage;

  // As inside a sentence: French, Italian, Spanish and Portuguese write them small. monthTitle() is for one alone.
  const MONTH_NAMES = [
    translate('January'), translate('February'), translate('March'), translate('April'), translate('May'), translate('June'),
    translate('July'), translate('August'), translate('September'), translate('October'), translate('November'), translate('December'),
  ];
  const SHORT_MONTH_NAMES = [
    translate('Jan'), translate('Feb'), translate('Mar'), translate('Apr'), translate('May', { context: 'short' }), translate('Jun'),
    translate('Jul'), translate('Aug'), translate('Sep'), translate('Oct'), translate('Nov'), translate('Dec'),
  ];

  // The user's own calendar day, 'YYYY-MM-DD'.
  function localToday() {
    const now = new Date();
    return now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0') + '-' + String(now.getDate()).padStart(2, '0');
  }

  // ----- What the preferences ask for -----

  function preference(key) {
    return typeof MaxPreferences === 'undefined' ? null : MaxPreferences.current()[key];
  }

  // The parts of a number (Intl), with the signs picked for thousands and decimals.
  function partsOf(format, value) {
    const parts = format.formatToParts(value);
    const id = preference('numbers');
    if (!id || id === 'comma') return parts;
    const { group, decimal } = MaxPreferences.CHOICES.numbers.find((option) => option.id === id);
    return parts.map((part) => (part.type === 'group' ? { ...part, value: group } : part.type === 'decimal' ? { ...part, value: decimal } : part));
  }

  function textOf(parts) {
    return parts.map((part) => part.value).join('');
  }

  const numberFormats = new Map();

  function numberFormat(options) {
    const key = JSON.stringify(options);
    if (!numberFormats.has(key)) numberFormats.set(key, new Intl.NumberFormat('en-GB', options));
    return numberFormats.get(key);
  }

  // A plain number: "1,234.5". options: as Intl.NumberFormat takes them.
  function number(value, options = {}) {
    return textOf(partsOf(numberFormat(options), value));
  }

  // ----- Money -----

  const moneyFormats = new Map();

  // Cents only where the page has them and the preferences do not rule them out.
  function showsCents(cents) {
    return cents && preference('cents') !== 'never';
  }

  // Smallest amount that does not round to zero.
  function smallestShown(cents) {
    return showsCents(cents) ? 0.005 : 0.5;
  }

  function moneyFormat(currency, hasCents) {
    const key = currency + (hasCents ? '' : ' without cents');
    if (!moneyFormats.has(key)) {
      const digits = hasCents ? {} : { minimumFractionDigits: 0, maximumFractionDigits: 0 };
      try {
        moneyFormats.set(key, new Intl.NumberFormat('en-GB', { style: 'currency', currency, currencyDisplay: 'narrowSymbol', ...digits }));
      } catch (error) {
        const plain = new Intl.NumberFormat('en-GB', hasCents ? { minimumFractionDigits: 2, maximumFractionDigits: 2 } : { maximumFractionDigits: 0 });
        moneyFormats.set(key, { formatToParts: (value) => [{ type: 'currency', value: currency }, { type: 'literal', value: ' ' }, ...plain.formatToParts(value)] });
      }
    }
    return moneyFormats.get(key);
  }

  function moneyParts(amount, currency, cents) {
    // No "-0.00" for an amount that rounds to zero.
    return partsOf(moneyFormat(currency, showsCents(cents)), Math.abs(amount) < smallestShown(cents) ? 0 : amount);
  }

  // "CHF 1,234.56", "€1,234.56", "¥1,235"; a code Intl does not know: "XYZ 1,234.56".
  // { cents: false }: rounded to whole units, "CHF 1,235".
  function money(amount, currency, { cents = true } = {}) {
    return textOf(moneyParts(amount, currency, cents));
  }

  // A page's main amount, without cents: its currency is written small.
  function showLargeMoney(target, amount, currency) {
    target.replaceChildren(
      ...moneyParts(amount, currency, false)
        .filter((part) => part.type !== 'literal')
        .map((part) => {
          if (part.type !== 'currency') return part.value;
          const symbol = document.createElement('span');
          symbol.className = 'amount-currency';
          symbol.textContent = part.value;
          return symbol;
        }),
    );
  }

  // A plus sign before an amount that does not round to zero.
  function signedMoney(amount, currency, { cents = true } = {}) {
    return (amount >= smallestShown(cents) ? '+' : '') + money(amount, currency, { cents });
  }

  // One decimal at most; never "-0%" (`|| 0` turns -0 into 0).
  function percent(value) {
    return number(Math.round(value * 10) / 10 || 0) + '%';
  }

  function signedPercent(value) {
    return (Math.round(value * 10) / 10 > 0 ? '+' : '') + percent(value);
  }

  // A change between two percentages, in points: "+2.5 pts", "-5 pts", "0 pts".
  function signedPoints(value) {
    const rounded = Math.round(value * 10) / 10 || 0;
    return translate('{points} pts', { points: (rounded > 0 ? '+' : '') + number(rounded) });
  }

  // "25 Dec", or "25 Dec 2025" with its year; in German "25. Dez". date: 'YYYY-MM-DD'.
  function shortDate(date, withYear) {
    const [year, month, day] = date.split('-').map(Number);
    const parts = { day, month: shortMonthName(month), year };
    return withYear ? translate('{day} {month} {year}', parts) : translate('{day} {month}', parts);
  }

  // "Thursday 31 December": today, in the header of a page.
  function longDate(date) {
    return capitalized(date.toLocaleDateString(locale(), { weekday: 'long', day: 'numeric', month: 'long' }));
  }

  // "25 Dec" this year, "25 Dec 2025" another year.
  function dayLabel(date, today) {
    return shortDate(date, date.substring(0, 4) !== today.substring(0, 4));
  }

  // "1 Jan – 18 Dec 2026"; across two years: "1 Oct 2025 – 18 Jan 2026".
  function rangeLabel(startDate, endDate) {
    return shortDate(startDate, startDate.substring(0, 4) !== endDate.substring(0, 4)) + ' – ' + shortDate(endDate, true);
  }

  // 1 to 12: "January" to "December", in a sentence.
  function monthName(monthNumber) {
    return MONTH_NAMES[monthNumber - 1];
  }

  // 1 to 12: "Jan" to "Dec", in a sentence.
  function shortMonthName(monthNumber) {
    return SHORT_MONTH_NAMES[monthNumber - 1];
  }

  // The same where the name stands alone: a heading, a column, a list to pick from.
  const monthTitle = (monthNumber) => capitalized(monthName(monthNumber));
  const shortMonthTitle = (monthNumber) => capitalized(shortMonthName(monthNumber));

  // 'YYYY-MM' or 'YYYY-MM-DD': "November 2026".
  function monthOfYear(date) {
    return monthName(Number(date.substring(5, 7))) + ' ' + date.substring(0, 4);
  }

  // The same with the short name: "Nov 2026".
  function shortMonthOfYear(date) {
    return shortMonthName(Number(date.substring(5, 7))) + ' ' + date.substring(0, 4);
  }

  return {
    localToday, showsCents, number, smallestShown, money, showLargeMoney, signedMoney, percent, signedPercent, signedPoints,
    shortDate, longDate, dayLabel, rangeLabel, monthName, shortMonthName, monthTitle, shortMonthTitle, monthOfYear, shortMonthOfYear,
  };
})();
