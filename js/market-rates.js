/* ===== Market rates: exchange rates and metal prices from Randata =====
 *
 * Currencies are converted and precious metals valued with the Randata market
 * cache in Resources/ (fx.json and metals.json), which Randata.sync() keeps
 * current and which stays readable offline. Randata quotes every currency in
 * USD per unit ("EURUSD=X") and the metals as futures in USD per troy ounce
 * ("GC=F"), so CHF values are reached through USD.
 *
 * Every lookup takes the latest daily close on or before the date asked for,
 * else the earliest close there is (dates before Randata's history).
 */

const MARKET_RATES_BASE_CURRENCY = 'CHF';
const MARKET_RATES_GRAMS_PER_TROY_OUNCE = 31.1034768;

// Randata's futures symbol for each metal type of a Precious Metal account.
const METAL_SYMBOLS = { Gold: 'GC=F', Silver: 'SI=F', Platinum: 'PL=F', Palladium: 'PA=F' };

// The bars of one symbol that carry a close, still date-ascending.
function _marketRatesBarsWithClose(bars) {
  return (bars || []).filter(bar => bar && bar.date && bar.close != null && bar.close > 0);
}

// Close of the latest bar on or before `date`, else of the earliest bar; null without bars.
function _marketRatesCloseOn(bars, date) {
  if (!bars || !bars.length) return null;
  let low = 0;
  let high = bars.length - 1;
  let found = -1;
  while (low <= high) {
    const middle = (low + high) >> 1;
    if (bars[middle].date <= (date || '')) {
      found = middle;
      low = middle + 1;
    } else {
      high = middle - 1;
    }
  }
  return bars[found >= 0 ? found : 0].close;
}

// Rates from Randata's fx and metal classes ({ data: { symbol: [bars] } }, as Randata.readClass() gives them).
function createMarketRates(fxClass, metalClass) {
  const usdPerUnitBars = {};
  const fxData = (fxClass && fxClass.data) || {};
  Object.keys(fxData).forEach(symbol => {
    const match = /^([A-Z]{3})USD=X$/.exec(symbol);
    if (match) usdPerUnitBars[match[1]] = _marketRatesBarsWithClose(fxData[symbol]);
  });
  const usdPerOunceBars = {};
  const metalData = (metalClass && metalClass.data) || {};
  Object.keys(METAL_SYMBOLS).forEach(metalType => {
    usdPerOunceBars[metalType] = _marketRatesBarsWithClose(metalData[METAL_SYMBOLS[metalType]]);
  });

  function usdPerUnit(currency, date) {
    if (currency === 'USD') return 1;
    return _marketRatesCloseOn(usdPerUnitBars[currency], date);
  }

  // CHF value of one unit of `currency` on `date`; null when Randata has no rate for it.
  function chfPerUnit(currency, date) {
    if (currency === MARKET_RATES_BASE_CURRENCY) return 1;
    const currencyInUsd = usdPerUnit(currency, date);
    const francInUsd = usdPerUnit(MARKET_RATES_BASE_CURRENCY, date);
    return currencyInUsd != null && francInUsd != null ? currencyInUsd / francInUsd : null;
  }

  // CHF price of one gram of a metal type on `date`; null without a price or a USD rate.
  function metalChfPerGram(metalType, date) {
    const usdPerOunce = _marketRatesCloseOn(usdPerOunceBars[metalType], date);
    const chfPerDollar = chfPerUnit('USD', date);
    if (usdPerOunce == null || chfPerDollar == null) return null;
    return usdPerOunce / MARKET_RATES_GRAMS_PER_TROY_OUNCE * chfPerDollar;
  }

  // Date of the first price of a metal type; null when there is none.
  function metalPricedFrom(metalType) {
    const bars = usdPerOunceBars[metalType];
    return bars && bars.length ? bars[0].date : null;
  }

  return { chfPerUnit, metalChfPerGram, metalPricedFrom };
}

// Factor that converts an amount in `fromCurrency` into `toCurrency` on `date`.
// A currency without any rate counts 1:1; currenciesWithoutRate() lets pages warn about it.
function currencyRateTo(marketRates, fromCurrency, toCurrency, date) {
  if (!fromCurrency || !toCurrency || fromCurrency === toCurrency) return 1;
  const fromInChf = marketRates ? marketRates.chfPerUnit(fromCurrency, date) : null;
  const toInChf = marketRates ? marketRates.chfPerUnit(toCurrency, date) : null;
  if (fromInChf == null || toInChf == null) return 1;
  return fromInChf / toInChf;
}

// The given currencies that have no rate at all, sorted
function currenciesWithoutRate(marketRates, currencies) {
  return [...new Set(currencies)]
    .filter(currency => currency && currency !== MARKET_RATES_BASE_CURRENCY)
    .filter(currency => !marketRates || marketRates.chfPerUnit(currency, todayIsoDate()) == null)
    .sort();
}

// Price per gram of a metal type in `toCurrency` on `date` (no date: today); null without a price
function metalSpotPerGram(marketRates, metalType, toCurrency, date) {
  const onDate = date || todayIsoDate();
  const chfPerGram = marketRates ? marketRates.metalChfPerGram(metalType, onDate) : null;
  if (chfPerGram == null) return null;
  return chfPerGram * currencyRateTo(marketRates, MARKET_RATES_BASE_CURRENCY, toCurrency || MARKET_RATES_BASE_CURRENCY, onDate);
}

// Value of a precious-metal account: quantity x market price per gram, else x its last trade price
function metalAccountValue(account, marketRates, date) {
  const spot = metalSpotPerGram(marketRates, account.metalType, account.currency || MARKET_RATES_BASE_CURRENCY, date);
  const price = spot != null ? spot : (account.pricePerGram || 0);
  return (account.quantity || 0) * price;
}

// The market rates of the current Randata cache, built again only when a sync replaced it.
const _marketRatesCache = { fxClass: null, metalClass: null, rates: null };
async function loadMarketRates() {
  const fxClass = await Randata.readClass('fx');
  const metalClass = await Randata.readClass('metal');
  if (!_marketRatesCache.rates || _marketRatesCache.fxClass !== fxClass || _marketRatesCache.metalClass !== metalClass) {
    _marketRatesCache.fxClass = fxClass;
    _marketRatesCache.metalClass = metalClass;
    _marketRatesCache.rates = createMarketRates(fxClass, metalClass);
  }
  return _marketRatesCache.rates;
}
