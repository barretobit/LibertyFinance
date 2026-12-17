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
 * can take a minute to wake up. Only market prices are kept, never account data.
 */

const MaxMarket = (() => {
  const RANDATA_URL = 'https://randata.onrender.com';
  const STORAGE_KEY = 'liberty-finance-max-market';
  const DAYS_BACK = 10;
  const FRESH_HOURS = 6;
  const REQUEST_TIMEOUT_SECONDS = 90;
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

  async function fetchCloses(today) {
    const url = RANDATA_URL + '/finance/history/range?from=' + daysBefore(today, DAYS_BACK) + '&to=' + today;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_SECONDS * 1000);
    try {
      const response = await fetch(url, { signal: controller.signal, credentials: 'omit' });
      if (!response.ok) throw new Error('Randata answered ' + response.status);
      const payload = await response.json();
      const closes = latestCloses(payload && payload.data);
      if (!Object.keys(closes).length) throw new Error('Randata sent no exchange rates');
      return closes;
    } finally {
      clearTimeout(timer);
    }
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

  return { METAL_SYMBOLS, latestCloses, createRates, savedRates, load };
})();
