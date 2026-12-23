/* ===== Max market rates (max/js/market.js) =====
 *
 * Exchange rates, precious metal prices and share prices from Randata, the market data
 * API (repository Randata). Randata quotes every currency in US dollars per unit
 * ("EURUSD=X"), the metals as futures in US dollars per troy ounce ("GC=F") and a share
 * in the currency of its exchange ("NESN.SW" in francs).
 *
 * Max needs only today's rates: it asks Randata for the bars of the last days
 * (GET /finance/history/range, served from Randata's memory) and keeps the latest
 * close of every symbol but the indexes. That small set is kept in this browser
 * for a few hours, so opening the dashboard again does not wait for Randata, which
 * can take a moment to wake up. Only market prices are kept, never account data.
 *
 * A period's investment performance also needs the rates of the day before it starts, and
 * the monthly and yearly cards and the forecast those of each month's and year's end (loadOn()).
 * Those can be 60 days, so they come from the whole history of each currency, metal and share the
 * profile uses (GET /finance/overview/{symbol}, about 16 KB each), asked once per page. A past
 * day's closes do not change, so the latest days asked are kept in this browser for good
 * (enough for every slide of both cards and the 5 years the forecast looks back). The charts of
 * the portfolios use the same histories for the price of each day they draw (loadPriceHistory()).
 *
 * Prices are those traded on their day (real_close), as they say what shares were worth then.
 * Randata's `close` is lower on every day before a dividend: right for returns, not for values.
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

  // The currency each exchange quotes its shares in, by the end of their symbols; US dollars for
  // the others (New York, and crypto such as BTC-USD). The same as on the Wall Street page.
  const QUOTE_CURRENCIES = {
    '.SW': 'CHF', '.DE': 'EUR', '.T': 'JPY', '.KS': 'KRW', '.HK': 'HKD', '.PA': 'EUR', '.L': 'GBP', '.MI': 'EUR', '.NS': 'INR',
    '.MC': 'EUR', '.CO': 'DKK', '.AS': 'EUR', '.BR': 'EUR', '.ST': 'SEK', '.OL': 'NOK', '.TO': 'CAD', '.AX': 'AUD',
    '.TW': 'TWD', '.SS': 'CNY', '.SZ': 'CNY', '.SR': 'SAR', '.SI': 'SGD',
  };
  // London quotes pence.
  const QUOTE_SCALES = { '.L': 0.01 };

  // An index ("^GSPC") is nothing one can hold.
  function isIndexSymbol(symbol) {
    return /^\^/.test(symbol);
  }

  // The currency of a share's prices and the factor to it.
  function quoteOf(symbol) {
    const ending = (/\.[A-Z]+$/.exec(symbol) || [''])[0];
    return { currency: QUOTE_CURRENCIES[ending] || 'USD', scale: QUOTE_SCALES[ending] || 1 };
  }

  // Calendar date `days` before `date` ('YYYY-MM-DD').
  function daysBefore(date, days) {
    return new Date(Date.parse(date + 'T00:00:00Z') - days * 86400000).toISOString().substring(0, 10);
  }

  // The price traded at the close of a day. The newest day of some exchanges has no real close
  // until the night after; its `close` is the same, as no dividend came after it yet.
  function tradedClose(realClose, close) {
    return realClose > 0 ? realClose : close;
  }

  // Latest close per symbol from Randata bars ({ symbol, date, close, real_close }), without the
  // indexes: { 'EURUSD=X': { date, close }, 'AAPL': { date, close }, ... }
  function latestCloses(bars) {
    const closes = {};
    (bars || []).forEach((bar) => {
      if (!bar || !bar.symbol || isIndexSymbol(bar.symbol) || !bar.date || !(bar.close > 0)) return;
      const known = closes[bar.symbol];
      if (!known || bar.date >= known.date) closes[bar.symbol] = { date: bar.date, close: tradedClose(bar.real_close, bar.close) };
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

    // Price of one share (or ETF, or crypto coin) in `currency`.
    function sharePrice(symbol, currency) {
      const latest = known[symbol];
      const quote = quoteOf(symbol);
      const factor = rate(quote.currency, currency);
      return latest && factor != null ? latest.close * quote.scale * factor : null;
    }

    // The date of the newest price used: "rates of <date>".
    const dates = Object.values(known).map((quote) => quote.date).sort();
    return {
      rate,
      metalPerGram,
      sharePrice,
      // The same rates with these closes in place of theirs: the prices of another day.
      withCloses: (otherCloses) => createRates({ ...known, ...otherCloses }),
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
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ fetchedAt: Date.now(), hasShares: true, closes }));
    } catch (error) {
      // fetched again next time
    }
  }

  // A copy from before Max kept share prices (hasShares) is asked again at once.
  function isFresh(saved) {
    return Boolean(saved) && Boolean(saved.hasShares) && Date.now() - saved.fetchedAt < FRESH_HOURS * 3600 * 1000;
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

  // { 'YYYY-MM-DD': closes } of the past days kept in this browser. Days from before Max used the
  // real closes (hasRealCloses) are asked again.
  function readHistory() {
    try {
      const saved = JSON.parse(localStorage.getItem(HISTORY_STORAGE_KEY) || 'null');
      return saved && saved.hasRealCloses && saved.days ? saved.days : {};
    } catch (error) {
      return {};
    }
  }

  // Keeps a day's closes, with the latest HISTORY_DAYS_KEPT days only.
  function saveHistory(date, closes) {
    try {
      const history = { ...readHistory(), [date]: closes };
      const kept = Object.keys(history).sort().slice(-HISTORY_DAYS_KEPT);
      const days = Object.fromEntries(kept.map((day) => [day, history[day]]));
      localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify({ hasRealCloses: true, days }));
    } catch (error) {
      // fetched again next time
    }
  }

  // The symbols of what a profile's accounts are worth by the market: their metals, and every share
  // ever traded in an account that follows its shares (automaticValues).
  function pricedSymbolsOf(data) {
    const accounts = data.accounts || [];
    const metals = accounts.map((account) => METAL_SYMBOLS[account.metalType]);
    const automaticIds = new Set(accounts.filter((account) => account.automaticValues && !account.metalType).map((account) => account.id));
    const shares = (data.transactions || []).filter((transaction) => automaticIds.has(transaction.accountId)).map((transaction) => transaction.symbol);
    return [...new Set([...metals, ...shares].filter(Boolean))].sort();
  }

  // The symbols that value a profile's accounts and assets ({ profile, accounts, transactions,
  // assets }) in its main currency: their currencies (the US dollar needs none), metals and shares.
  function symbolsOf(data) {
    const priced = pricedSymbolsOf(data);
    const currencies = [
      ...[data.profile, ...(data.accounts || []), ...(data.assets || [])].map((item) => item.mainCurrency || item.currency),
      ...priced.map((symbol) => quoteOf(symbol).currency),
    ];
    return [...new Set([...currencies.filter((currency) => currency && currency !== 'USD').map((currency) => currency + 'USD=X'), ...priced])].sort();
  }

  // Every daily close of the symbols asked on this page, by today's date and symbol: promises, so
  // days asked together share one request.
  const seriesByKey = new Map();

  // { date: [], close: [], isWhole }, the oldest day first. isWhole: false when Randata, without
  // its database, sent the last year only. Without any day when Randata does not know the symbol.
  function seriesOf(symbol, today) {
    const key = today + ' ' + symbol;
    if (!seriesByKey.has(key)) {
      const series = fetchJson('/finance/overview/' + encodeURIComponent(symbol)).then((answer) => {
        if (!answer) return { date: [], close: [], isWhole: true };
        const realCloses = answer.real_close || [];
        const closes = (answer.close || []).map((close, index) => tradedClose(realCloses[index], close));
        return { date: answer.date || [], close: closes, isWhole: answer.source !== 'cache' };
      });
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

  // The metal and share prices of a profile's accounts through time: a function of the day
  // ('YYYY-MM-DD') that gives the closes of that day, for rates.withCloses(). null when the
  // profile has none, or when Randata cannot be reached.
  async function loadPriceHistory(data, today) {
    const symbols = pricedSymbolsOf(data);
    if (!symbols.length) return null;
    try {
      const allSeries = await Promise.all(symbols.map((symbol) => seriesOf(symbol, today)));
      return (date) => Object.fromEntries(symbols.map((symbol, index) => [symbol, closeOn(allSeries[index], date)]).filter(([, close]) => close));
    } catch (error) {
      return null;
    }
  }

  // The price history a page draws its charts with. ask(data, today): loads it, unless it is there
  // or on its way for the same metals and shares; onLoaded() runs once it is there.
  // askAgain(): one that could not be loaded is asked for the next time.
  function createPriceHistory(onLoaded) {
    let askedFor = '';
    let closesOn = null;
    let isLoading = false;

    async function ask(data, today) {
      const symbols = pricedSymbolsOf(data).join(' ');
      if (symbols === askedFor) return;
      askedFor = symbols;
      isLoading = true;
      const loaded = await loadPriceHistory(data, today);
      // Asked again meanwhile, for other metals or shares.
      if (symbols !== askedFor) return;
      isLoading = false;
      closesOn = loaded;
      onLoaded();
    }

    return {
      ask,
      askAgain: () => {
        if (!closesOn && !isLoading) askedFor = '';
      },
      closesOn: () => closesOn,
      isLoading: () => isLoading,
    };
  }

  return { METAL_SYMBOLS, latestCloses, quoteOf, createRates, savedRates, load, pricedSymbolsOf, symbolsOf, loadOn, loadPriceHistory, createPriceHistory };
})();
