/* ===== Max market rates (max/js/market.js) =====
 *
 * Exchange rates and precious metal prices from Randata, the market data API
 * (repository Randata). Randata quotes every currency in US dollars per unit
 * ("EURUSD=X") and the metals as futures in US dollars per troy ounce ("GC=F").
 *
 * Max needs only today's rates: it asks Randata for the bars of the last days
 * (GET /finance/history/range, served from Randata's memory) and keeps the latest
 * close of every exchange rate and metal. That small set is kept in this browser
 * for a few hours, so opening the dashboard again does not wait for Randata, which
 * can take a moment to wake up. Only market prices are kept, never account data.
 *
 * A period's investment performance also needs the rates of the day before it starts, and
 * the monthly and yearly cards and the forecast those of each month's and year's end (loadOn()).
 * Those can be 60 days, so they come from the whole history of each currency and metal the
 * profile uses (GET /finance/overview/{symbol}, about 16 KB each), asked once per page. A past
 * day's closes do not change, so the latest days asked are kept in this browser for good
 * (enough for every slide of both cards and the 5 years the forecast looks back).
 */

const MaxMarket = (() => {
  const RANDATA_URL = 'https://randata.runasp.net';
  const STORAGE_KEY = 'liberty-finance-max-market';
  const HISTORY_STORAGE_KEY = 'liberty-finance-max-market-history';
  const HISTORY_DAYS_KEPT = 80;
  // A day this recent may still get its closing bars: it is fetched again rather than kept.
  const SETTLED_AFTER_DAYS = 3;
  const DAYS_BACK = 10;
  const FRESH_HOURS = 6;
  const REQUEST_TIMEOUT_SECONDS = 30;
  const GRAMS_PER_TROY_OUNCE = 31.1034768;
  // Randata's futures symbol for each metal type of a Precious Metal account.
  const METAL_SYMBOLS = { Gold: 'GC=F', Silver: 'SI=F', Platinum: 'PL=F', Palladium: 'PA=F' };

  // Exchange rates ("...=X") and metal futures ("...=F"): the only symbols Max uses.
  function isRateSymbol(symbol) {
    return /=X$/.test(symbol) || /=F$/.test(symbol);
  }

  // Calendar date `days` before `date` ('YYYY-MM-DD').
  function daysBefore(date, days) {
    return new Date(Date.parse(date + 'T00:00:00Z') - days * 86400000).toISOString().substring(0, 10);
  }

  // Latest close per symbol from Randata bars ({ symbol, date, close }), rate symbols only:
  // { 'EURUSD=X': { date, close }, ... }
  function latestCloses(bars) {
    const closes = {};
    (bars || []).forEach((bar) => {
      if (!bar || !isRateSymbol(bar.symbol) || !bar.date || !(bar.close > 0)) return;
      const known = closes[bar.symbol];
      if (!known || bar.date >= known.date) closes[bar.symbol] = { date: bar.date, close: bar.close };
    });
    return closes;
  }

  // Rates from latest closes. Every answer is null when Randata has no price for it.
  function createRates(closes) {
    const known = closes || {};

    function usdPerUnit(currency) {
      if (currency === 'USD') return 1;
      const quote = known[currency + 'USD=X'];
      return quote ? quote.close : null;
    }

    // Factor that turns an amount in `fromCurrency` into `toCurrency`.
    function rate(fromCurrency, toCurrency) {
      if (fromCurrency === toCurrency) return 1;
      const fromInUsd = usdPerUnit(fromCurrency);
      const toInUsd = usdPerUnit(toCurrency);
      return fromInUsd != null && toInUsd != null ? fromInUsd / toInUsd : null;
    }

    // Price of one gram of a metal type ('Gold', ...) in `currency`.
    function metalPerGram(metalType, currency) {
      const quote = known[METAL_SYMBOLS[metalType]];
      const currencyInUsd = usdPerUnit(currency);
      if (!quote || currencyInUsd == null) return null;
      return quote.close / GRAMS_PER_TROY_OUNCE / currencyInUsd;
    }

    // The date of the newest price used: "rates of <date>".
    const dates = Object.values(known).map((quote) => quote.date).sort();
    return {
      rate,
      metalPerGram,
      knows: (currency) => usdPerUnit(currency) != null,
      asOf: dates.length ? dates[dates.length - 1] : null,
    };
  }

  // ==================== Browser copy ====================

  function readSaved() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
      return saved && saved.closes && saved.fetchedAt ? saved : null;
    } catch (error) {
      return null;
    }
  }

  function save(closes) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ fetchedAt: Date.now(), closes }));
    } catch (error) {
      // fetched again next time
    }
  }

  function isFresh(saved) {
    return Boolean(saved) && Date.now() - saved.fetchedAt < FRESH_HOURS * 3600 * 1000;
  }

  // ==================== Randata ====================

  // The JSON answer, or null when Randata does not have it (404).
  async function fetchJson(path) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_SECONDS * 1000);
    try {
      const response = await fetch(RANDATA_URL + path, { signal: controller.signal, credentials: 'omit' });
      if (response.status === 404) return null;
      if (!response.ok) throw new Error('Randata answered ' + response.status);
      return await response.json();
    } finally {
      clearTimeout(timer);
    }
  }

  // Latest closes of the days up to `lastDate` ('YYYY-MM-DD').
  async function fetchCloses(lastDate) {
    const payload = await fetchJson('/finance/history/range?from=' + daysBefore(lastDate, DAYS_BACK) + '&to=' + lastDate);
    const closes = latestCloses(payload && payload.data);
    if (!Object.keys(closes).length) throw new Error('Randata sent no exchange rates');
    return closes;
  }

  // The rates saved in this browser, however old ({ rates, isFresh }), or null: a page can
  // show them at once and call load() when they are not fresh.
  function savedRates() {
    const saved = readSaved();
    return saved ? { rates: createRates(saved.closes), isFresh: isFresh(saved) } : null;
  }

  // Today's rates: from Randata, else the last copy kept in this browser however old,
  // else null. `today` is 'YYYY-MM-DD'.
  async function load(today) {
    try {
      const closes = await fetchCloses(today);
      save(closes);
      return createRates(closes);
    } catch (error) {
      const saved = readSaved();
      return saved ? createRates(saved.closes) : null;
    }
  }

  // ==================== Rates of a past day ====================

  // { 'YYYY-MM-DD': closes } of the past days kept in this browser.
  function readHistory() {
    try {
      const history = JSON.parse(localStorage.getItem(HISTORY_STORAGE_KEY) || 'null');
      return history && typeof history === 'object' ? history : {};
    } catch (error) {
      return {};
    }
  }

  // Keeps a day's closes, with the latest HISTORY_DAYS_KEPT days only.
  function saveHistory(date, closes) {
    try {
      const history = { ...readHistory(), [date]: closes };
      const kept = Object.keys(history).sort().slice(-HISTORY_DAYS_KEPT);
      localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(Object.fromEntries(kept.map((day) => [day, history[day]]))));
    } catch (error) {
      // fetched again next time
    }
  }

  // The symbols that value a profile's accounts and assets ({ profile, accounts, assets }) in its
  // main currency: their currencies (the US dollar needs none) and metals.
  function symbolsOf(data) {
    const accounts = data.accounts || [];
    const currencies = [data.profile, ...accounts, ...(data.assets || [])].map((item) => item.mainCurrency || item.currency);
    const metals = accounts.map((account) => METAL_SYMBOLS[account.metalType]);
    return [...new Set([...currencies.filter((currency) => currency && currency !== 'USD').map((currency) => currency + 'USD=X'), ...metals.filter(Boolean)])].sort();
  }

  // Every daily close of the symbols asked on this page, by today's date and symbol: promises, so
  // days asked together share one request.
  const seriesByKey = new Map();

  // { date: [], close: [], isWhole }, the oldest day first. isWhole: false when Randata, without
  // its database, sent the last year only. Without any day when Randata does not know the symbol.
  function seriesOf(symbol, today) {
    const key = today + ' ' + symbol;
    if (!seriesByKey.has(key)) {
      const series = fetchJson('/finance/overview/' + encodeURIComponent(symbol)).then((answer) =>
        answer ? { date: answer.date || [], close: answer.close || [], isWhole: answer.source !== 'cache' } : { date: [], close: [], isWhole: true },
      );
      seriesByKey.set(key, series);
      // Asked again the next time.
      series.catch(() => seriesByKey.delete(key));
    }
    return seriesByKey.get(key);
  }

  // The latest close on or before `date` and at most DAYS_BACK days older ({ date, close }), or null.
  function closeOn(series, date) {
    const earliest = daysBefore(date, DAYS_BACK);
    for (let index = series.date.length - 1; index >= 0 && series.date[index] >= earliest; index--) {
      if (series.date[index] <= date && series.close[index] > 0) return { date: series.date[index], close: series.close[index] };
    }
    return null;
  }

  // Rates of a past day `date` (the latest closes on or before it) for `symbols` (symbolsOf()), or
  // null when Randata cannot be reached or has none of them that day. `today` is 'YYYY-MM-DD': a
  // day settled by then is kept in this browser, and only symbols not kept yet are asked for.
  async function loadOn(date, today, symbols) {
    const kept = readHistory()[date] || {};
    const missing = symbols.filter((symbol) => !kept[symbol]);
    if (!missing.length) return createRates(kept);
    try {
      const found = {};
      const allSeries = await Promise.all(missing.map((symbol) => seriesOf(symbol, today)));
      allSeries.forEach((series, index) => {
        const close = closeOn(series, date);
        if (close) found[missing[index]] = close;
        else if (!series.isWhole) throw new Error('Randata has only the last year at the moment');
      });
      const closes = { ...kept, ...found };
      if (!Object.keys(closes).length) return null;
      if (Object.keys(found).length && date <= daysBefore(today, SETTLED_AFTER_DAYS)) saveHistory(date, closes);
      return createRates(closes);
    } catch (error) {
      return null;
    }
  }

  return { METAL_SYMBOLS, latestCloses, createRates, savedRates, load, symbolsOf, loadOn };
})();
