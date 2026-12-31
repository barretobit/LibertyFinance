/* ===== Max Wall Street figures (js/wall-street-figures.js) =====
 *
 * The numbers of the Wall Street page, worked out from Randata's market overview
 * (GET /market/overview) and, for one asset, its daily closes (GET /market/overview/{symbol}).
 * No page access and no storage: plain functions, tested in tests/max-wall-street.test.js.
 *
 * The overview gives each asset its latest close and, in `base`, the close each period is
 * measured from: 1D (the bar before), 1W, 1M, 3M, 6M, YTD (last 31 December), 1Y, 3Y, 5Y and
 * 10Y, calendar based. A change is close / base - 1.
 *
 * Money assets (stocks, ETFs, commodities, crypto) show in the currency picked: their price
 * at today's rate, their change with the rate of the period's first day too, so a Swiss
 * viewer sees what a dollar share did in francs. Rates come from the overview's FX pairs
 * ("EURUSD=X": dollars per euro). Without a rate the asset stays in its own currency.
 * Indexes and FX pairs are points and rates, never converted.
 */

const MaxWallStreetFigures = (() => {
  const { translate } = MaxLanguage;
  const PERIODS = [
    { key: '1d', label: translate('1D'), name: translate('since the day before') },
    { key: '1w', label: translate('1W'), name: translate('over 1 week') },
    { key: '1m', label: translate('1M'), name: translate('over 1 month') },
    { key: '3m', label: translate('3M'), name: translate('over 3 months') },
    { key: 'ytd', label: translate('YTD'), name: translate('since 1 January') },
    { key: '1y', label: translate('1Y'), name: translate('over 1 year') },
    { key: '5y', label: translate('5Y'), name: translate('over 5 years') },
    { key: '10y', label: translate('10Y'), name: translate('over 10 years') },
  ];
  // Every period an asset's RETURNS lists (the overview has all of them).
  const RETURN_PERIODS = [
    { key: '1d', label: translate('1D') },
    { key: '1w', label: translate('1W') },
    { key: '1m', label: translate('1M') },
    { key: '3m', label: translate('3M') },
    { key: '6m', label: translate('6M') },
    { key: 'ytd', label: translate('YTD') },
    { key: '1y', label: translate('1Y') },
    { key: '3y', label: translate('3Y') },
    { key: '5y', label: translate('5Y') },
    { key: '10y', label: translate('10Y') },
  ];
  // The chart of one asset: calendar days back, YTD from last 31 December, MAX all of it.
  const CHART_PERIODS = [
    { key: '1m', label: translate('1M'), days: 30 },
    { key: '3m', label: translate('3M'), days: 91 },
    { key: 'ytd', label: translate('YTD') },
    { key: '1y', label: translate('1Y'), days: 365 },
    { key: '5y', label: translate('5Y'), days: 1826 },
    { key: 'max', label: translate('Max') },
  ];
  // The changes a row of the desktop table shows; another period picked takes the place of the
  // one closest to it.
  const TABLE_PERIODS = ['1d', '1m', 'ytd', '1y'];
  const TABLE_PERIOD_REPLACED = { '1w': '1m', '3m': '1m', '5y': '1y', '10y': '1y' };
  const CLASSES = [
    { key: 'index', label: translate('Indexes'), one: translate('Index') },
    { key: 'stock', label: translate('Stocks'), one: translate('Stock') },
    { key: 'etf', label: translate('ETFs'), one: translate('ETF') },
    { key: 'metal', label: translate('Commodities'), one: translate('Commodity') },
    { key: 'crypto', label: translate('Crypto'), one: translate('Crypto') },
    { key: 'fx', label: translate('FX'), one: translate('FX') },
  ];
  // The classes priced in money: converted to the currency picked.
  const MONEY_CLASSES = ['stock', 'etf', 'metal', 'crypto'];
  // The PULSE cards, in this order (the ones Randata tracks).
  const PULSE_SYMBOLS = ['^GSPC', '^IXIC', '^SSMI', '^STOXX50E', 'GC=F', 'BTC-USD'];
  const PULSE_NAMES = { '^GSPC': 'S&P 500', '^IXIC': 'Nasdaq', '^SSMI': 'SMI', '^STOXX50E': 'Euro Stoxx 50', 'BTC-USD': 'Bitcoin' };
  // The commodities Randata tracks; the names of companies and funds are the same in every language.
  const COMMODITY_NAMES = {
    'GC=F': translate('Gold'), 'SI=F': translate('Silver'), 'PL=F': translate('Platinum'), 'PA=F': translate('Palladium'),
    'HG=F': translate('Copper'), 'CL=F': translate('Crude Oil (WTI)'),
  };
  const FEAR_GAUGE_SYMBOL = '^VIX';
  // Stablecoins hold their dollar: never movers.
  const STABLECOINS = ['USDT-USD', 'USDC-USD'];
  const GRAMS_PER_TROY_OUNCE = 31.1034768;
  const DAY_MILLISECONDS = 86400000;

  // Listing region from the exchange suffix of a symbol without one in the catalogue. No
  // suffix: US. Region is where it trades, so US-listed ADRs (ASML, TSM) stay US.
  const SUFFIX_REGIONS = {
    '.SW': 'CH', '.DE': 'DE', '.T': 'JP', '.KS': 'KR', '.HK': 'HK', '.PA': 'FR', '.L': 'GB', '.MI': 'IT', '.NS': 'IN',
    '.MC': 'ES', '.CO': 'DK', '.AS': 'NL', '.BR': 'BE', '.ST': 'SE', '.OL': 'NO', '.TO': 'CA', '.AX': 'AU',
    '.TW': 'TW', '.SS': 'CN', '.SZ': 'CN', '.SR': 'SA', '.SI': 'SG',
  };
  const REGION_CURRENCIES = {
    US: 'USD', CH: 'CHF', DE: 'EUR', JP: 'JPY', KR: 'KRW', HK: 'HKD', FR: 'EUR', GB: 'GBp', IT: 'EUR', IN: 'INR',
    ES: 'EUR', DK: 'DKK', NL: 'EUR', BE: 'EUR', SE: 'SEK', NO: 'NOK', CA: 'CAD', AU: 'AUD', TW: 'TWD', CN: 'CNY',
    SA: 'SAR', SG: 'SGD',
  };
  const REGION_NAMES = {
    US: 'United States', CH: 'Switzerland', DE: 'Germany', JP: 'Japan', KR: 'South Korea', HK: 'Hong Kong', FR: 'France',
    GB: 'United Kingdom', IT: 'Italy', IN: 'India', ES: 'Spain', DK: 'Denmark', NL: 'Netherlands', BE: 'Belgium',
    SE: 'Sweden', NO: 'Norway', CA: 'Canada', AU: 'Australia', TW: 'Taiwan', CN: 'China', SA: 'Saudi Arabia', SG: 'Singapore',
  };

  // ==================== One asset ====================

  function regionOf(asset) {
    if (asset.region) return String(asset.region).toUpperCase();
    const symbol = String(asset.symbol || '').toUpperCase();
    const suffix = Object.keys(SUFFIX_REGIONS).find((ending) => symbol.endsWith(ending));
    return suffix ? SUFFIX_REGIONS[suffix] : 'US';
  }

  // The currency of an asset's prices and the factor to it: London quotes pence ('GBp').
  function priceCurrencyOf(asset) {
    const currency = asset.currency || (asset.type === 'stock' || asset.type === 'etf' ? REGION_CURRENCIES[regionOf(asset)] : 'USD') || 'USD';
    return currency === 'GBp' ? { currency: 'GBP', scale: 0.01 } : { currency: String(currency).toUpperCase(), scale: 1 };
  }

  function isMoney(asset) {
    return MONEY_CLASSES.includes(asset.type);
  }

  // The name of a region or a currency in the language of the page, as the browser knows it; null in
  // English, where Randata's names stay, and for one it does not know.
  function browserName(type, code) {
    if (MaxLanguage.isEnglish()) return null;
    try {
      const name = new Intl.DisplayNames([MaxLanguage.locale()], { type, fallback: 'none' }).of(code);
      return name ? MaxLanguage.capitalized(name) : null;
    } catch (error) {
      return null;
    }
  }

  function regionName(region) {
    return browserName('region', region) || REGION_NAMES[region] || region;
  }

  // "Euro / US Dollar" in the language of the page.
  function currencyPairName(asset) {
    const pair = asset.type === 'fx' ? /^([A-Z]{3})([A-Z]{3})=X$/.exec(asset.symbol) : null;
    const names = pair ? [browserName('currency', pair[1]), browserName('currency', pair[2])] : [];
    return names.length && names.every(Boolean) ? names.join(' / ') : null;
  }

  // Its name; Randata's `display` is a short code (BTC, XAU), not a name.
  function nameOf(asset) {
    return PULSE_NAMES[asset.symbol] || COMMODITY_NAMES[asset.symbol] || currencyPairName(asset) || asset.name || asset.display || asset.symbol;
  }

  // What a commodity's price is for, from Randata's unit ("USD per troy ounce"): 'troy ounce',
  // 'pound', 'barrel'; null when it has none.
  function unitOf(asset) {
    const match = /per\s+(.+)$/i.exec(String(asset.unit || ''));
    return match ? match[1].trim().toLowerCase() : null;
  }

  // ==================== Exchange rates ====================

  // Rates from the overview's FX pairs, today and at the start of each period.
  // rate(from, to, period): what one `from` is worth in `to` (period null: today), or null.
  function createConverter(assets) {
    const dollarsPer = { USD: { today: 1, base: null } };
    (assets || []).forEach((asset) => {
      if (asset.type !== 'fx' || !(asset.close > 0)) return;
      const direct = /^([A-Z]{3})USD=X$/.exec(asset.symbol);
      const inverse = /^USD([A-Z]{3})=X$/.exec(asset.symbol);
      if (direct && !dollarsPer[direct[1]]) dollarsPer[direct[1]] = { today: asset.close, base: asset.base || {} };
      else if (inverse && !dollarsPer[inverse[1]]) {
        const inverted = {};
        Object.entries(asset.base || {}).forEach(([key, value]) => {
          inverted[key] = value > 0 ? 1 / value : null;
        });
        dollarsPer[inverse[1]] = { today: 1 / asset.close, base: inverted };
      }
    });

    function dollars(currency, period) {
      const known = dollarsPer[currency];
      if (!known) return null;
      if (currency === 'USD' || !period) return known.today;
      return known.base[period] > 0 ? known.base[period] : null;
    }

    function rate(from, to, period) {
      if (from === to) return 1;
      const fromDollars = dollars(from, period);
      const toDollars = dollars(to, period);
      return fromDollars != null && toDollars != null ? fromDollars / toDollars : null;
    }

    return { rate, knows: (currency) => Boolean(dollarsPer[currency]) };
  }

  // An asset's price in `currency`: { value, currency, converted }. Points and FX rates, and
  // assets without a rate, keep their own (converted: false).
  function priceOf(asset, currency, converter) {
    const own = priceCurrencyOf(asset);
    const value = asset.close * own.scale;
    if (!isMoney(asset)) return { value, currency: null, converted: false };
    const factor = converter.rate(own.currency, currency, null);
    return factor == null ? { value, currency: own.currency, converted: false } : { value: value * factor, currency, converted: own.currency !== currency };
  }

  // The change over a period in percent, in `currency` for money assets; null without a base.
  function changeOf(asset, period, currency, converter) {
    const base = asset.base && asset.base[period];
    if (!(base > 0) || !(asset.close > 0)) return null;
    let ratio = asset.close / base;
    if (isMoney(asset)) {
      const own = priceCurrencyOf(asset).currency;
      const today = converter.rate(own, currency, null);
      const then = converter.rate(own, currency, period);
      if (today != null && then != null) ratio *= today / then;
    }
    return (ratio - 1) * 100;
  }

  // ==================== Lists ====================

  // The overview's assets with their figures for the period and currency picked.
  function buildItems(overview, period, currency) {
    const assets = (overview && overview.assets) || [];
    const converter = createConverter(assets);
    return assets.map((asset) => ({
      asset,
      symbol: asset.symbol,
      type: asset.type,
      name: nameOf(asset),
      region: regionOf(asset),
      price: priceOf(asset, currency, converter),
      change: changeOf(asset, period, currency, converter),
    }));
  }

  // Search a name or a symbol (any case, any part of it).
  function matches(item, query) {
    const wanted = String(query || '').trim().toLowerCase();
    if (!wanted) return true;
    return item.name.toLowerCase().includes(wanted) || item.symbol.toLowerCase().includes(wanted) || String(item.asset.name || '').toLowerCase().includes(wanted);
  }

  // sort: 'rise' (largest rise first), 'fall' (largest fall first) or 'name'. No change: last.
  function sortItems(items, sort) {
    const sorted = [...items];
    if (sort === 'name') return sorted.sort((first, second) => first.name.localeCompare(second.name));
    const direction = sort === 'fall' ? 1 : -1;
    return sorted.sort((first, second) => {
      if (first.change == null || second.change == null) return (first.change == null) - (second.change == null);
      return direction * (first.change - second.change) || first.name.localeCompare(second.name);
    });
  }

  // The periods of the desktop table's columns, the picked one always among them.
  function tablePeriods(picked) {
    return TABLE_PERIODS.map((key) => (TABLE_PERIOD_REPLACED[picked] === key ? picked : key));
  }

  // The regions of a list of stocks, the most listed first.
  function regionsOf(items) {
    const counts = new Map();
    items.forEach((item) => counts.set(item.region, (counts.get(item.region) || 0) + 1));
    return [...counts.entries()].sort((first, second) => second[1] - first[1] || first[0].localeCompare(second[0])).map(([region]) => region);
  }

  // The largest rises and falls of the period: stocks, ETFs, commodities and crypto.
  function movers(items, count) {
    const moving = items.filter((item) => isMoney(item.asset) && item.change != null && !STABLECOINS.includes(item.symbol));
    return {
      rises: sortItems(moving.filter((item) => item.change > 0), 'rise').slice(0, count),
      falls: sortItems(moving.filter((item) => item.change < 0), 'fall').slice(0, count),
    };
  }

  // Per class: how many rose, fell and stayed flat over the period.
  function breadth(items) {
    return CLASSES.filter((assetClass) => assetClass.key !== 'fx')
      .map((assetClass) => {
        const changes = items.filter((item) => item.type === assetClass.key && item.symbol !== FEAR_GAUGE_SYMBOL && item.change != null).map((item) => item.change);
        return {
          key: assetClass.key,
          label: assetClass.label,
          rose: changes.filter((change) => change > 0).length,
          fell: changes.filter((change) => change < 0).length,
          flat: changes.filter((change) => change === 0).length,
        };
      })
      .filter((row) => row.rose + row.fell + row.flat > 0);
  }

  // The VIX level as a mood.
  function fearZone(level) {
    if (level == null || !(level >= 0)) return null;
    if (level < 15) return { label: translate('Calm'), tone: 'calm' };
    if (level < 20) return { label: translate('Normal'), tone: 'normal' };
    if (level < 30) return { label: translate('Nervous'), tone: 'nervous' };
    return { label: translate('Fearful'), tone: 'fearful' };
  }

  // Where today's price sits in its 52-week range: 0 (the low) to 1 (the high), or null.
  function rangePosition(asset) {
    const low = asset.low_52w;
    const high = asset.high_52w;
    if (!(low > 0) || !(high > low)) return null;
    return Math.min(1, Math.max(0, (asset.close - low) / (high - low)));
  }

  // ==================== Your holdings ====================

  // Every symbol the user's open accounts hold (bought minus sold), summed over accounts:
  // [{ symbol, shares, accountCount }], the most shares first. holdingsOf: MaxValuation.holdingsOf.
  function userHoldings(accounts, transactions, today, holdingsOf) {
    const open = (accounts || []).filter((account) => !account.disabledOn || account.disabledOn > today);
    const openIds = new Set(open.map((account) => account.id));
    const byAccount = new Map();
    (transactions || []).forEach((transaction) => {
      if (!openIds.has(transaction.accountId)) return;
      if (!byAccount.has(transaction.accountId)) byAccount.set(transaction.accountId, []);
      byAccount.get(transaction.accountId).push(transaction);
    });
    const bySymbol = new Map();
    byAccount.forEach((accountTransactions) => {
      holdingsOf(accountTransactions, today).forEach((holding) => {
        const symbol = String(holding.symbol).trim().toUpperCase();
        const total = bySymbol.get(symbol) || { symbol, shares: 0, accountCount: 0 };
        total.shares += holding.shares;
        total.accountCount += 1;
        bySymbol.set(symbol, total);
      });
    });
    return [...bySymbol.values()].sort((first, second) => first.symbol.localeCompare(second.symbol));
  }

  // What holdings are worth in `currency` and what they gained over the period. A symbol
  // Randata does not track, or without a rate, has a null value and counts in no total.
  function valueHoldings(holdings, itemsBySymbol, period, currency, converter) {
    let total = 0;
    let gain = 0;
    let startTotal = 0;
    const rows = holdings.map((holding) => {
      const item = itemsBySymbol.get(holding.symbol) || null;
      if (!item || !isMoney(item.asset) || item.price.currency !== currency) return { ...holding, item, value: null, gain: null };
      const value = holding.shares * item.price.value;
      const asset = item.asset;
      const own = priceCurrencyOf(asset);
      const base = asset.base && asset.base[period];
      const thenRate = converter.rate(own.currency, currency, period);
      const startValue = base > 0 && thenRate != null ? holding.shares * base * own.scale * thenRate : null;
      total += value;
      if (startValue != null) {
        gain += value - startValue;
        startTotal += startValue;
      }
      return { ...holding, item, value, gain: startValue != null ? value - startValue : null };
    });
    rows.sort((first, second) => (second.value || 0) - (first.value || 0) || first.symbol.localeCompare(second.symbol));
    return { rows, total, gain, gainPercent: startTotal > 0 ? (gain / startTotal) * 100 : null };
  }

  // ==================== One asset's chart ====================

  function addDays(date, days) {
    return new Date(Date.parse(date + 'T00:00:00Z') + days * DAY_MILLISECONDS).toISOString().substring(0, 10);
  }

  // The day a chart period is measured from, counted back from the latest close.
  function chartStart(periodKey, lastDate, firstDate) {
    if (periodKey === 'max') return firstDate;
    if (periodKey === 'ytd') return Number(lastDate.substring(0, 4)) - 1 + '-12-31';
    const period = CHART_PERIODS.find((item) => item.key === periodKey) || CHART_PERIODS[0];
    return addDays(lastDate, -period.days);
  }

  // Index of the last close on or before `date`; the first one when the history starts later.
  function startIndex(dates, date) {
    let low = 0;
    let high = dates.length - 1;
    let found = 0;
    while (low <= high) {
      const middle = (low + high) >> 1;
      if (dates[middle] <= date) {
        found = middle;
        low = middle + 1;
      } else {
        high = middle - 1;
      }
    }
    return found;
  }

  // One asset's closes over a chart period ({ date: [], close: [] } from Randata): the points,
  // the change, the highest and lowest close, the largest fall from a high (drawdown) and the
  // yearly volatility of the daily changes (365 trading days for crypto, else 252).
  function chartWindow(series, periodKey, assetType) {
    const dates = (series && series.date) || [];
    const closes = (series && series.close) || [];
    if (dates.length < 2) return null;
    const first = startIndex(dates, chartStart(periodKey, dates[dates.length - 1], dates[0]));
    const points = [];
    for (let index = first; index < dates.length; index++) {
      if (closes[index] > 0) points.push({ date: dates[index], value: closes[index] });
    }
    if (points.length < 2) return null;
    const values = points.map((point) => point.value);
    let peak = values[0];
    let drawdown = 0;
    values.forEach((value) => {
      if (value > peak) peak = value;
      else drawdown = Math.max(drawdown, (peak - value) / peak);
    });
    const changes = [];
    for (let index = 1; index < values.length; index++) changes.push(values[index] / values[index - 1] - 1);
    const mean = changes.reduce((sum, value) => sum + value, 0) / changes.length;
    const variance = changes.reduce((sum, value) => sum + (value - mean) * (value - mean), 0) / changes.length;
    const tradingDays = assetType === 'crypto' ? 365 : 252;
    const startValue = values[0];
    const endValue = values[values.length - 1];
    return {
      points,
      startValue,
      endValue,
      change: (endValue / startValue - 1) * 100,
      high: Math.max(...values),
      low: Math.min(...values),
      drawdown: drawdown * 100,
      volatility: changes.length >= 2 ? Math.sqrt(variance) * Math.sqrt(tradingDays) * 100 : null,
    };
  }

  // Round values between two prices for the chart's axis (steps of 1, 2, 2.5 or 5 times a power
  // of ten), about `count` of them: { ticks, decimals }, decimals: enough to write the step.
  function priceTicks(lowest, highest, count) {
    if (!(highest > lowest) || !(count > 0)) return { ticks: [], decimals: 2 };
    const roughStep = (highest - lowest) / count;
    const power = 10 ** Math.floor(Math.log10(roughStep));
    const step = [1, 2, 2.5, 5, 10].map((factor) => factor * power).find((candidate) => candidate >= roughStep * 0.999);
    const ticks = [];
    for (let multiple = Math.ceil(lowest / step); multiple * step <= highest; multiple++) ticks.push(multiple * step);
    let decimals = 0;
    while (decimals < 8 && Math.abs(step * 10 ** decimals - Math.round(step * 10 ** decimals)) > 1e-6) decimals++;
    return { ticks, decimals };
  }

  // The days to write under a chart, `maximumCount` at most: [{ index, label }]. Days for some
  // weeks, the first close of a month up to about two years (January as its year), else of a year.
  function dateTicks(points, maximumCount) {
    if (points.length < 2 || !(maximumCount > 0)) return [];
    const days = (Date.parse(points[points.length - 1].date) - Date.parse(points[0].date)) / DAY_MILLISECONDS;
    const yearOf = (point) => Number(point.date.substring(0, 4));
    const monthOf = (point) => Number(point.date.substring(5, 7));
    if (days <= 45) {
      const step = Math.ceil(points.length / maximumCount);
      return points
        .map((point, index) => ({ index, label: translate('{day} {month}', { day: Number(point.date.substring(8, 10)), month: MaxFormat.shortMonthName(monthOf(point)) }) }))
        .filter((tick) => tick.index % step === 0);
    }
    const byYear = days > 800;
    const numberOf = byYear ? yearOf : (point) => yearOf(point) * 12 + monthOf(point) - 1;
    const starts = points.map((point, index) => ({ index, number: numberOf(point) })).filter((start) => start.index > 0 && start.number !== numberOf(points[start.index - 1]));
    const step = (byYear ? [1, 2, 5, 10] : [1, 2, 3, 6, 12]).find((candidate) => starts.filter((start) => start.number % candidate === 0).length <= maximumCount);
    return starts
      .filter((start) => step && start.number % step === 0)
      .map(({ index, number }) => ({ index, label: byYear || number % 12 === 0 ? String(yearOf(points[index])) : MaxFormat.shortMonthName((number % 12) + 1) }));
  }

  return {
    PERIODS,
    RETURN_PERIODS,
    CHART_PERIODS,
    CLASSES,
    PULSE_SYMBOLS,
    FEAR_GAUGE_SYMBOL,
    GRAMS_PER_TROY_OUNCE,
    regionName,
    regionOf,
    priceCurrencyOf,
    isMoney,
    nameOf,
    unitOf,
    createConverter,
    priceOf,
    changeOf,
    buildItems,
    matches,
    sortItems,
    tablePeriods,
    regionsOf,
    movers,
    breadth,
    fearZone,
    rangePosition,
    userHoldings,
    valueHoldings,
    chartStart,
    chartWindow,
    priceTicks,
    dateTicks,
  };
})();
