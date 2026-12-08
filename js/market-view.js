/* ===== Wall Street (app.html #wall-street and the standalone market.html) =====
 *
 * One period, one list, one chart:
 *  - a single period selector and currency drive the whole page,
 *  - a pulse strip shows the benchmarks at a glance,
 *  - a screener (one tab per asset class) feeds a focus panel that charts the
 *    selected asset and compares it with others on demand,
 *  - movers, breadth and a stock heatmap summarise the period.
 *
 * It reads the Randata market files and reuses the pure helpers of
 * pages-wallstreet.js (FX rates, currency scaling, regions, flags).
 * The currency and metal weight are saved in the settings; the page opens in
 * the viewer's local currency until one is chosen.
 */

// Periods are calendar based, so 1Y means one year for stocks (252 sessions)
// and for crypto (365 sessions) alike. YTD starts from last year's close.
const MARKET_PERIODS = [
  { key: "1w", label: "1W", days: 7 },
  { key: "1m", label: "1M", days: 30 },
  { key: "3m", label: "3M", days: 91 },
  { key: "6m", label: "6M", days: 182 },
  { key: "ytd", label: "YTD" },
  { key: "1y", label: "1Y", days: 365 },
  { key: "5y", label: "5Y", days: 1826 },
  { key: "10y", label: "10Y", days: 3652 },
];
const MARKET_HORIZONS = ["1w", "1m", "3m", "6m", "ytd", "1y", "5y", "10y"];
const MARKET_LONG_PERIODS = ["1y", "5y", "10y"];
// Candles stay readable up to a year of daily bars.
const MARKET_CANDLE_PERIODS = ["1w", "1m", "3m", "6m", "ytd", "1y"];

const MARKET_TABS = [
  { key: "index", label: "INDEXES" },
  { key: "etf", label: "ETFs" },
  { key: "stock", label: "STOCKS" },
  { key: "commodity", label: "COMMODITIES" },
  { key: "crypto", label: "CRYPTO" },
  { key: "fx", label: "FX" },
];
const MARKET_CLASS_LABEL = { index: "INDEX", etf: "ETF", stock: "STOCK", commodity: "COMMODITY", crypto: "CRYPTO", fx: "FX" };

const MARKET_PULSE_SYMBOLS = ["^GSPC", "^IXIC", "^SSMI", "^STOXX50E", "^N225", "GC=F", "CL=F", "BTC-USD", "EURUSD=X", "^VIX"];
const MARKET_PULSE_NAMES = {
  "^GSPC": "S&P 500", "^IXIC": "NASDAQ", "^SSMI": "SMI", "^STOXX50E": "EURO STOXX 50", "^N225": "NIKKEI 225",
  "GC=F": "GOLD", "CL=F": "OIL (WTI)", "BTC-USD": "BITCOIN", "EURUSD=X": "EUR / USD", "^VIX": "VIX · FEAR",
};

// The VIX is a fear gauge, not a market: it is kept out of breadth, movers and
// averages, and shown on its own scale. Stablecoins are kept out for the same reason.
const MARKET_FEAR_GAUGE_SYMBOL = "^VIX";
const MARKET_STABLECOIN_SYMBOLS = ["USDT-USD"];

const MARKET_COMPARE_LIMIT = 4;
const MARKET_COMPARE_COLORS = ["#33ccff", "#ffcc00", "#ff66cc", "#ff9900", "#9966ff"];
const MARKET_UP_COLOR = "#33ff33";
const MARKET_DOWN_COLOR = "#ff3333";

const MARKET_REGION_NAMES = {
  US: "UNITED STATES", CH: "SWITZERLAND", DE: "GERMANY", FR: "FRANCE", IT: "ITALY", ES: "SPAIN",
  GB: "UNITED KINGDOM", UK: "UNITED KINGDOM", DK: "DENMARK", JP: "JAPAN", HK: "HONG KONG",
  KR: "SOUTH KOREA", IN: "INDIA", EU: "EUROZONE", GLO: "GLOBAL", INT: "INTERNATIONAL", EM: "EMERGING MARKETS",
  NO: "NORWAY", SE: "SWEDEN", CN: "CHINA", AU: "AUSTRALIA", NZ: "NEW ZEALAND", CA: "CANADA",
  NL: "NETHERLANDS", BE: "BELGIUM", TW: "TAIWAN", SA: "SAUDI ARABIA", SG: "SINGAPORE",
};
// The Americas, then Europe, then Asia-Pacific and the Middle East.
const MARKET_REGION_ORDER = [
  "US", "CA", "CH", "DE", "FR", "GB", "IT", "ES", "NL", "BE", "DK", "SE", "NO",
  "JP", "HK", "CN", "KR", "TW", "IN", "SG", "AU", "SA",
];
// A region without its own index here is compared with the S&P 500.
const MARKET_REGION_BENCHMARK = {
  US: "^GSPC", CH: "^SSMI", DE: "^GDAXI", FR: "^FCHI", GB: "^FTSE", UK: "^FTSE",
  IT: "^STOXX50E", ES: "^STOXX50E", NL: "^STOXX50E", BE: "^STOXX50E",
  DK: "^STOXX50E", SE: "^STOXX50E", NO: "^STOXX50E", EU: "^STOXX50E",
  JP: "^N225", HK: "^HSI", KR: "^KS11",
};
const MARKET_ETF_PROFILE = {
  VOO: { region: "US", kind: "S&P 500" }, IVV: { region: "US", kind: "S&P 500" }, SPY: { region: "US", kind: "S&P 500" },
  VTI: { region: "US", kind: "US TOTAL MARKET" }, QQQ: { region: "US", kind: "NASDAQ-100" },
  VT: { region: "GLO", kind: "WORLD EQUITY" }, VEA: { region: "INT", kind: "DEVELOPED EX-US" },
  VXUS: { region: "INT", kind: "INTERNATIONAL EQUITY" }, VWO: { region: "EM", kind: "EMERGING MARKETS" },
  EEM: { region: "EM", kind: "EMERGING MARKETS" }, EWJ: { region: "JP", kind: "JAPAN EQUITY" },
  EWG: { region: "DE", kind: "GERMANY EQUITY" }, VGK: { region: "EU", kind: "EUROPE EQUITY" },
  BND: { region: "US", kind: "US BONDS" }, TLT: { region: "US", kind: "LONG TREASURIES" },
  IYR: { region: "US", kind: "REAL ESTATE" }, XLK: { region: "US", kind: "TECH SECTOR" },
  XLF: { region: "US", kind: "FINANCIALS SECTOR" }, XLE: { region: "US", kind: "ENERGY SECTOR" },
  GLD: { region: "GLO", kind: "GOLD" }, SLV: { region: "GLO", kind: "SILVER" }, IBIT: { region: "GLO", kind: "BITCOIN" },
  "CSSMI.SW": { region: "CH", kind: "SMI" },
};
// Futures quote units: precious metals per troy ounce, copper per pound, oil per barrel.
const MARKET_COMMODITY_UNIT = { "GC=F": "oz", "SI=F": "oz", "PL=F": "oz", "PA=F": "oz", "HG=F": "lb", "CL=F": "bbl" };
// Square icons in icons/commodities/: metal tiles with the element symbol, an oil drop.
const MARKET_COMMODITY_ICON = { "GC=F": "xau", "SI=F": "xag", "PL=F": "xpt", "PA=F": "xpd", "HG=F": "xcu", "CL=F": "wti" };
// Same style in icons/crypto/: a tile in the coin's colour with its symbol.
const MARKET_CRYPTO_ICON = {
  "BTC-USD": "btc", "ETH-USD": "eth", "USDT-USD": "usdt", "SOL-USD": "sol",
  "BNB-USD": "bnb", "DOGE-USD": "doge", "ADA-USD": "ada", "LTC-USD": "ltc",
};
const MARKET_CURRENCY_REGION = {
  EUR: "EU", CHF: "CH", GBP: "GB", JPY: "JP", HKD: "HK", CNY: "CN",
  DKK: "DK", NOK: "NO", SEK: "SE", AUD: "AU", NZD: "NZ", CAD: "CA",
  TWD: "TW", INR: "IN", SGD: "SG", KRW: "KR", SAR: "SA",
};

// ---------- default currency ----------
// The page opens in the currency of where the viewer is, read from the browser's
// time zone (no location prompt, no network call): Switzerland and Liechtenstein
// show CHF, the rest of Europe EUR, the Americas USD. Places whose own currency
// the selector offers (UK, Sweden, Canada, Japan, ...) get that one instead.
const MARKET_TIME_ZONE_CURRENCY = {
  "Europe/Zurich": "CHF", "Europe/Vaduz": "CHF",
  "Europe/London": "GBP", "Europe/Belfast": "GBP", "Europe/Guernsey": "GBP", "Europe/Jersey": "GBP",
  "Europe/Isle_of_Man": "GBP", "Europe/Gibraltar": "GBP", GB: "GBP", "GB-Eire": "GBP",
  "Europe/Stockholm": "SEK", "Europe/Oslo": "NOK", "Arctic/Longyearbyen": "NOK", "Europe/Copenhagen": "DKK",
  Eire: "EUR", Portugal: "EUR", Poland: "EUR", Iceland: "EUR",
  "Asia/Tokyo": "JPY", Japan: "JPY",
  "Asia/Shanghai": "CNY", "Asia/Urumqi": "CNY", "Asia/Chongqing": "CNY", "Asia/Harbin": "CNY", PRC: "CNY",
  "Asia/Hong_Kong": "HKD", Hongkong: "HKD",
  "Asia/Taipei": "TWD", ROC: "TWD",
  "Asia/Singapore": "SGD", Singapore: "SGD",
  "Asia/Kolkata": "INR", "Asia/Calcutta": "INR",
  "Pacific/Auckland": "NZD", "Pacific/Chatham": "NZD", NZ: "NZD",
};
[
  "St_Johns", "Halifax", "Glace_Bay", "Moncton", "Goose_Bay", "Blanc-Sablon", "Toronto", "Montreal", "Nipigon",
  "Thunder_Bay", "Iqaluit", "Pangnirtung", "Atikokan", "Winnipeg", "Rainy_River", "Resolute", "Rankin_Inlet",
  "Regina", "Swift_Current", "Edmonton", "Cambridge_Bay", "Yellowknife", "Inuvik", "Creston", "Dawson_Creek",
  "Fort_Nelson", "Whitehorse", "Dawson", "Vancouver",
].forEach((city) => (MARKET_TIME_ZONE_CURRENCY["America/" + city] = "CAD"));
// Checked in order, after the exact names above.
const MARKET_TIME_ZONE_PREFIX_CURRENCY = [
  ["Australia/", "AUD"], ["Canada/", "CAD"],
  ["Europe/", "EUR"], ["Atlantic/Canary", "EUR"], ["Atlantic/Madeira", "EUR"], ["Atlantic/Azores", "EUR"],
  ["Atlantic/Faroe", "DKK"], ["Atlantic/Reykjavik", "EUR"], ["Arctic/", "EUR"],
  ["America/", "USD"], ["US/", "USD"], ["Brazil/", "USD"], ["Mexico/", "USD"], ["Chile/", "USD"],
];
// Only when the time zone says nothing about the place (UTC, Etc/...): the region of the browser language.
const MARKET_LANGUAGE_REGION_CURRENCY = {
  CH: "CHF", LI: "CHF", GB: "GBP", SE: "SEK", JP: "JPY", CN: "CNY", HK: "HKD", AU: "AUD", NZ: "NZD", CA: "CAD",
  NO: "NOK", DK: "DKK", FO: "DKK", TW: "TWD", SG: "SGD", IN: "INR",
};
const MARKET_EUROPEAN_REGIONS = [
  "AD", "AL", "AT", "BA", "BE", "BG", "BY", "CY", "CZ", "DE", "DK", "EE", "ES", "FI", "FO", "FR", "GR", "HR", "HU",
  "IE", "IS", "IT", "LT", "LU", "LV", "MC", "MD", "ME", "MK", "MT", "NL", "NO", "PL", "PT", "RO", "RS", "RU", "SI",
  "SK", "SM", "UA", "VA", "XK",
];

function marketDefaultCurrency(timeZone, languages) {
  const offered = (currency) => (_WALL_STREET_CURRENCIES.indexOf(currency) !== -1 ? currency : "USD");
  const zone = String(timeZone || "");
  if (MARKET_TIME_ZONE_CURRENCY[zone]) return offered(MARKET_TIME_ZONE_CURRENCY[zone]);
  const prefixMatch = MARKET_TIME_ZONE_PREFIX_CURRENCY.find((entry) => zone.indexOf(entry[0]) === 0);
  if (prefixMatch) return offered(prefixMatch[1]);
  const placeless = !zone || /^(UTC|GMT|UCT|Universal|Zulu|Etc\/)/.test(zone);
  if (!placeless) return "USD";
  for (const language of languages || []) {
    let region = "";
    try {
      region = new Intl.Locale(language).region || "";
    } catch (error) {
      continue;
    }
    if (!region) continue;
    if (MARKET_LANGUAGE_REGION_CURRENCY[region]) return offered(MARKET_LANGUAGE_REGION_CURRENCY[region]);
    if (MARKET_EUROPEAN_REGIONS.indexOf(region) !== -1) return "EUR";
    return "USD";
  }
  return "USD";
}

// ---------- pure helpers ----------

function marketPeriod(periodKey) {
  return MARKET_PERIODS.find((period) => period.key === periodKey) || MARKET_PERIODS[1];
}

// The date whose close the period's change is measured from.
function marketPeriodBaseDate(periodKey, today) {
  if (periodKey === "ytd") return parseInt(today.slice(0, 4), 10) - 1 + "-12-31";
  return wallStreetDateAddDays(today, -marketPeriod(periodKey).days);
}

// Index of the last bar on or before `date`, or -1 when the history starts later.
function marketBaseIndex(bars, date) {
  let low = 0;
  let high = bars.length - 1;
  let found = -1;
  while (low <= high) {
    const middle = (low + high) >> 1;
    if (bars[middle].date <= date) {
      found = middle;
      low = middle + 1;
    } else {
      high = middle - 1;
    }
  }
  return found;
}

function marketFormatPrice(value) {
  if (value == null || !isFinite(value)) return "—";
  const magnitude = Math.abs(value);
  const decimals = magnitude >= 1 ? 2 : magnitude >= 0.01 ? 4 : 6;
  return value.toLocaleString("en-GB", { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
}

function marketFormatAxisPrice(value) {
  const magnitude = Math.abs(value);
  if (magnitude >= 10000) return value.toLocaleString("en-GB", { maximumFractionDigits: 0 });
  return marketFormatPrice(value);
}

function marketFormatPercent(value, decimals) {
  if (value == null || !isFinite(value)) return "—";
  return (value >= 0 ? "+" : "") + value.toFixed(decimals == null ? 2 : decimals) + "%";
}

function marketDirectionClass(value) {
  if (value == null || !isFinite(value) || value === 0) return "market-flat";
  return value > 0 ? "market-up" : "market-down";
}

function marketArrow(value) {
  if (value == null || !isFinite(value) || value === 0) return "";
  return value > 0 ? "&#9650; " : "&#9660; ";
}

function marketAxisDate(dateText, long) {
  if (!dateText) return "";
  const date = new Date(dateText + "T00:00:00Z");
  return long
    ? date.toLocaleDateString("en-GB", { month: "short", year: "numeric", timeZone: "UTC" })
    : date.toLocaleDateString("en-GB", { day: "2-digit", month: "short", timeZone: "UTC" });
}

function marketSparkline(values, className) {
  const points = (values || []).filter((value) => value != null && isFinite(value));
  if (points.length < 2) return "";
  const step = Math.max(1, Math.ceil(points.length / 90));
  const sampled = [];
  for (let index = 0; index < points.length; index += step) sampled.push(points[index]);
  if ((points.length - 1) % step !== 0) sampled.push(points[points.length - 1]);
  const up = points[points.length - 1] >= points[0];
  const minimum = Math.min.apply(null, sampled);
  const maximum = Math.max.apply(null, sampled);
  const span = maximum - minimum || 1;
  const coordinates = sampled.map((value, index) => ((index / (sampled.length - 1)) * 100).toFixed(2) + "," + (28 - ((value - minimum) / span) * 24 - 2).toFixed(2));
  return (
    '<svg class="' + className + '" viewBox="0 0 100 28" preserveAspectRatio="none" aria-hidden="true">' +
    '<polygon points="0,28 ' + coordinates.join(" ") + ' 100,28" fill="' + (up ? "rgba(51,255,51,0.10)" : "rgba(255,51,51,0.10)") + '"/>' +
    '<polyline points="' + coordinates.join(" ") + '" fill="none" stroke="' + (up ? MARKET_UP_COLOR : MARKET_DOWN_COLOR) + '" stroke-width="1.3" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>' +
    "</svg>"
  );
}

function marketFlagHtml(regionCode) {
  const title = escapeHtml(MARKET_REGION_NAMES[regionCode] || regionCode || "");
  const flagFile = _WALL_STREET_FLAG_FILES[regionCode];
  // Every flag file is drawn at 3:2 and shown in the same box; the Swiss flag is square.
  if (flagFile) return '<img class="ws-flag' + (flagFile === "ch" ? " ws-flag-sq" : "") + '" src="flags/' + flagFile + '.svg?v=4" alt="' + title + '" title="' + title + '" loading="lazy"/>';
  if (regionCode === "GLO" || regionCode === "INT" || regionCode === "EM") return '<img class="ws-flag" src="flags/globe.svg?v=4" alt="' + title + '" title="' + title + '" loading="lazy"/>';
  return '<span class="market-badge" title="' + title + '">' + escapeHtml(regionCode || "") + "</span>";
}

function marketItemBadge(item) {
  if (item.icon) return '<img class="market-icon" src="' + item.icon + '" alt="' + escapeHtml(item.badge || "") + '" title="' + escapeHtml(item.name) + '" loading="lazy"/>';
  if (item.region) return marketFlagHtml(item.region);
  return '<span class="market-badge">' + escapeHtml(item.badge || "") + "</span>";
}

// Change of `bars` against its own base close, sampled on `dates` (carrying the
// last close forward over days the asset did not trade).
function marketRelativeSeries(bars, dates, baseDate) {
  const foundIndex = marketBaseIndex(bars, baseDate);
  const partialHistory = foundIndex < 0;
  const baseIndex = partialHistory ? 0 : foundIndex;
  const base = bars[baseIndex].close;
  const values = [];
  let pointer = baseIndex;
  dates.forEach((date) => {
    if (date < bars[baseIndex].date) {
      values.push(partialHistory ? null : 0);
      return;
    }
    while (pointer + 1 < bars.length && bars[pointer + 1].date <= date) pointer++;
    values.push(base ? (bars[pointer].close / base - 1) * 100 : null);
  });
  return values;
}

function marketWindowStatistics(item) {
  const bars = item.bars;
  const closes = [];
  let high = bars[item.baseIndex].close;
  let low = bars[item.baseIndex].close;
  for (let index = item.baseIndex; index < bars.length; index++) {
    const bar = bars[index];
    closes.push(bar.close);
    if (index === item.baseIndex) continue;
    high = Math.max(high, bar.high != null ? bar.high : bar.close);
    low = Math.min(low, bar.low != null ? bar.low : bar.close);
  }
  let peak = closes[0];
  let maxDrawdown = 0;
  closes.forEach((close) => {
    if (close > peak) peak = close;
    else if (peak > 0) maxDrawdown = Math.max(maxDrawdown, (peak - close) / peak);
  });
  const dailyReturns = [];
  for (let index = 1; index < closes.length; index++) {
    if (closes[index - 1]) dailyReturns.push(closes[index] / closes[index - 1] - 1);
  }
  let volatility = null;
  if (dailyReturns.length >= 2) {
    const mean = dailyReturns.reduce((sum, value) => sum + value, 0) / dailyReturns.length;
    const variance = dailyReturns.reduce((sum, value) => sum + (value - mean) * (value - mean), 0) / dailyReturns.length;
    const sessionsPerYear = item.assetClass === "crypto" ? 365 : 252;
    volatility = Math.sqrt(variance) * Math.sqrt(sessionsPerYear) * 100;
  }
  return { high: high * item.priceScale, low: low * item.priceScale, maxDrawdown: maxDrawdown * 100, volatility };
}

function marketFearZone(level) {
  if (level == null || !isFinite(level)) return { label: "—", color: "#999999" };
  if (level < 15) return { label: "CALM", color: "#33ff33" };
  if (level < 20) return { label: "NORMAL", color: "#aaccff" };
  if (level < 30) return { label: "NERVOUS", color: "#ffcc00" };
  return { label: "FEARFUL", color: "#ff3333" };
}

function marketHeatColor(change, cap) {
  if (change == null || !isFinite(change)) return "#1a1a1a";
  const strength = Math.min(1, Math.abs(change) / cap);
  const from = [34, 34, 34];
  const to = change >= 0 ? [18, 150, 48] : [190, 34, 34];
  const mix = (channel) => Math.round(from[channel] + (to[channel] - from[channel]) * strength);
  return "rgb(" + mix(0) + "," + mix(1) + "," + mix(2) + ")";
}

function marketMedian(values) {
  if (!values.length) return null;
  const sorted = values.slice().sort((first, second) => first - second);
  const middle = sorted.length >> 1;
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

// Dashed line at the period's starting value, so "above/below where we began" reads at a glance.
const marketBaselinePlugin = {
  id: "marketBaseline",
  afterDatasetsDraw(chart, args, options) {
    if (!options || options.value == null) return;
    const scale = chart.scales.y;
    if (!scale) return;
    const y = scale.getPixelForValue(options.value);
    const area = chart.chartArea;
    if (y < area.top || y > area.bottom) return;
    const context = chart.ctx;
    context.save();
    context.setLineDash([4, 4]);
    context.strokeStyle = "rgba(200,200,200,0.35)";
    context.lineWidth = 1;
    context.beginPath();
    context.moveTo(area.left, y);
    context.lineTo(area.right, y);
    context.stroke();
    context.restore();
  },
};

const MARKET_AXIS_TICKS = { color: "#999999", font: { family: "'Share Tech Mono', monospace", size: 10 } };

// ---------- page ----------

const MarketView = {
  period: "1m",
  currency: "USD",
  tab: "index",
  query: "",
  region: "",
  metalWeight: "oz",
  sortKey: "period",
  sortDescending: true,
  selectedSymbol: "^GSPC",
  compareSymbols: [],
  compareColorBySymbol: {},
  chartMode: "line",
  file: null,
  items: [],
  itemBySymbol: {},
  chart: null,
  navObserver: null,
  today: null,
  baseDate: null,

  // Entry point: Pages.wallStreet() in the app, the bootstrap in market.html.
  async show() {
    // The route change destroyed the charts in App._charts, this one included.
    this.chart = null;
    await this.loadPreferences();
    this.bindControls();
    this.followNavHeight();
    return this.load(false);
  },

  // The nav wraps to two lines on narrower screens: the sticky toolbar sits right under it.
  followNavHeight() {
    const nav = document.querySelector(".gtanav");
    const page = document.getElementById("page-wall-street");
    if (this.navObserver || !nav || !page || typeof ResizeObserver === "undefined") return;
    this.navObserver = new ResizeObserver(() => page.style.setProperty("--market-nav-height", nav.getBoundingClientRect().height + "px"));
    this.navObserver.observe(nav);
  },

  // A saved currency wins; otherwise the one of where the viewer is.
  async loadPreferences() {
    let settings = {};
    try {
      settings = (await DB.getSettings()) || {};
    } catch (error) {}
    const currencySelect = document.getElementById("market-currency");
    if (settings.wallStreetCurrency && _WALL_STREET_CURRENCIES.indexOf(settings.wallStreetCurrency) !== -1) {
      this.currency = settings.wallStreetCurrency;
      currencySelect.title = "";
    } else {
      const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || "";
      this.currency = marketDefaultCurrency(timeZone, navigator.languages || [navigator.language]);
      currencySelect.title = "DEFAULT FROM YOUR TIME ZONE" + (timeZone ? " (" + timeZone + ")" : "");
    }
    if (settings.wallStreetMetalWeight && _WALL_STREET_METAL_WEIGHTS[settings.wallStreetMetalWeight]) this.metalWeight = settings.wallStreetMetalWeight;
  },

  async savePreferences() {
    try {
      const settings = (await DB.getSettings()) || {};
      settings.wallStreetCurrency = this.currency;
      settings.wallStreetMetalWeight = this.metalWeight;
      // Keys of the previous Wall Street page.
      ["wsCurrency", "wsMetalWeight", "wsCryptoLog", "wsStockSort", "wsStockRegion"].forEach((key) => delete settings[key]);
      await DB.saveSettings(settings);
    } catch (error) {}
  },

  isShown() {
    const page = document.getElementById("page-wall-street");
    return !!page && page.classList.contains("active");
  },

  async load(forceSync) {
    const loading = document.getElementById("ws-loading");
    if (loading) loading.classList.add("show");
    try {
      const shownVersion = Randata.dataVersion();
      let file = await Randata.readFile();
      let syncing = null;
      if (forceSync) {
        const result = await Randata.sync({ force: true });
        file = await Randata.readFile();
        App.toast(result.status === "offline" ? "MARKET DATA OFFLINE" : result.status === "fresh" ? "MARKET DATA AVAILABLE" : "MARKET DATA SYNCED");
      } else if (file.synced_date) {
        syncing = Randata.sync();
      } else {
        await Randata.sync();
        file = await Randata.readFile();
      }
      this.file = file;
      this.buildItems();
      // The viewer may have left the page while the files were read.
      if (this.isShown()) this.renderAll();
      if (syncing) {
        // Redraw once if the background sync brought new bars; the next visit reads them anyway.
        return syncing.then(async () => {
          if (Randata.dataVersion() === shownVersion || !this.isShown()) return;
          this.file = await Randata.readFile();
          this.buildItems();
          this.renderAll();
        });
      }
    } finally {
      if (loading) loading.classList.remove("show");
    }
  },

  bindControls() {
    const periodElement = document.getElementById("market-period");
    periodElement.innerHTML = MARKET_PERIODS.map((period) => '<span class="perf-btn" data-period="' + period.key + '">' + period.label + "</span>").join("");
    periodElement.onclick = (event) => {
      const button = event.target.closest("[data-period]");
      if (button) this.setPeriod(button.dataset.period);
    };

    const currencySelect = document.getElementById("market-currency");
    currencySelect.value = this.currency;
    currencySelect.onchange = () => {
      this.currency = currencySelect.value;
      currencySelect.title = "";
      this.savePreferences();
      this.buildItems();
      this.renderAll();
    };

    const resyncButton = document.getElementById("market-resync");
    resyncButton.onclick = async () => {
      resyncButton.disabled = true;
      resyncButton.textContent = "SYNCING...";
      try {
        await this.load(true);
      } finally {
        resyncButton.disabled = false;
        resyncButton.textContent = "RESYNC";
      }
    };

    const searchInput = document.getElementById("market-search");
    searchInput.oninput = () => {
      this.query = searchInput.value.trim().toLowerCase();
      this.renderScreener();
    };

    const regionSelect = document.getElementById("market-region");
    regionSelect.onchange = () => {
      this.region = regionSelect.value;
      this.renderScreener();
    };

    const weightSelect = document.getElementById("market-weight");
    weightSelect.value = this.metalWeight;
    weightSelect.onchange = () => {
      this.metalWeight = weightSelect.value;
      this.savePreferences();
      this.buildItems();
      this.renderAll();
    };

    document.getElementById("market-tabs").onclick = (event) => {
      const button = event.target.closest("[data-tab]");
      if (button) this.setTab(button.dataset.tab);
    };

    document.getElementById("market-table-head").onclick = (event) => {
      const header = event.target.closest("[data-sort]");
      if (!header) return;
      const sortKey = header.dataset.sort;
      if (this.sortKey === sortKey) this.sortDescending = !this.sortDescending;
      else {
        this.sortKey = sortKey;
        this.sortDescending = sortKey !== "name";
      }
      this.renderScreener();
    };

    document.getElementById("market-table-body").onclick = (event) => {
      const compareButton = event.target.closest("[data-compare]");
      if (compareButton) {
        event.stopPropagation();
        this.toggleCompare(compareButton.dataset.compare);
        return;
      }
      const row = event.target.closest("[data-symbol]");
      if (row) this.select(row.dataset.symbol);
    };

    const selectFromElement = (event) => {
      const target = event.target.closest("[data-symbol]");
      if (target) this.select(target.dataset.symbol, { revealInScreener: true });
    };
    document.getElementById("market-pulse").onclick = selectFromElement;
    document.getElementById("market-movers").onclick = selectFromElement;
    document.getElementById("market-heatmap").onclick = selectFromElement;
    document.getElementById("market-breadth").onclick = (event) => {
      const row = event.target.closest("[data-tab]");
      if (row) this.setTab(row.dataset.tab);
      else selectFromElement(event);
    };
  },

  // ---------- data ----------

  buildItems() {
    const file = this.file || {};
    const data = file.data || {};
    const assets = file.assets || [];
    const usdPerUnit = wallStreetRateMap(data, assets);
    const today = todayIsoDate();
    const baseDate = marketPeriodBaseDate(this.period, today);
    const weight = _WALL_STREET_METAL_WEIGHTS[this.metalWeight] || _WALL_STREET_METAL_WEIGHTS.oz;
    const items = [];
    const itemBySymbol = {};

    assets.forEach((asset) => {
      if (!asset || !asset.symbol) return;
      const symbol = asset.symbol;
      // Trailing intraday bars can carry a null close: only real closes count.
      const bars = (data[symbol] || []).filter((bar) => bar && bar.date && bar.close != null);
      if (bars.length < 2) return;
      const assetClass = asset.class === "metal" ? "commodity" : asset.class || "index";
      const item = { symbol, meta: asset, assetClass, bars, name: asset.name || symbol, priceScale: 1 };

      let nativeCurrency = "USD";
      if (assetClass === "index") {
        // An index the catalog lists without a region (KOSPI) takes the one of its quote currency.
        item.region = asset.region || MARKET_CURRENCY_REGION[_WALL_STREET_INDEX_CURRENCY[symbol]] || "";
        item.isFearGauge = symbol === MARKET_FEAR_GAUGE_SYMBOL;
        item.subtitle = symbol.replace("^", "") + (item.isFearGauge ? " · FEAR GAUGE" : " · POINTS");
      } else if (assetClass === "stock") {
        item.region = wallStreetStockRegion(symbol);
        nativeCurrency = wallStreetStockCurrency(symbol);
        item.subtitle = symbol;
      } else if (assetClass === "etf") {
        const profile = MARKET_ETF_PROFILE[symbol] || {};
        item.region = profile.region || "US";
        item.kind = profile.kind || "";
        item.subtitle = symbol + (item.kind ? " · " + item.kind : "");
        // An ETF trades in the currency of its listing venue (CSSMI.SW in CHF), like a stock.
        nativeCurrency = wallStreetStockCurrency(symbol);
      } else if (assetClass === "commodity") {
        item.badge = asset.display || symbol;
        item.unit = MARKET_COMMODITY_UNIT[symbol] || "";
        if (MARKET_COMMODITY_ICON[symbol]) item.icon = "icons/commodities/" + MARKET_COMMODITY_ICON[symbol] + ".svg?v=1";
        item.subtitle = (asset.display || symbol) + (item.unit === "oz" ? " · PRECIOUS METAL" : item.unit === "bbl" ? " · ENERGY" : " · INDUSTRIAL METAL");
      } else if (assetClass === "crypto") {
        item.badge = asset.display || symbol.replace("-USD", "");
        item.isStablecoin = MARKET_STABLECOIN_SYMBOLS.indexOf(symbol) !== -1;
        if (MARKET_CRYPTO_ICON[symbol]) item.icon = "icons/crypto/" + MARKET_CRYPTO_ICON[symbol] + ".svg?v=1";
        item.subtitle = item.badge + (item.isStablecoin ? " · STABLECOIN" : "");
      } else if (assetClass === "fx") {
        const baseCurrency = symbol.slice(0, 3);
        item.region = MARKET_CURRENCY_REGION[baseCurrency] || "";
        item.badge = baseCurrency;
        item.subtitle = "USD PER 1 " + baseCurrency;
      }

      // Index levels are points and FX rates are quoted against USD; every
      // other price is converted to the chosen currency (native when no FX pair).
      if (assetClass === "index") {
        item.displayCurrency = null;
      } else if (assetClass === "fx") {
        item.displayCurrency = "USD";
      } else {
        const scale = wallStreetCurrencyScale(usdPerUnit, nativeCurrency, this.currency);
        item.priceScale = scale == null ? 1 : scale;
        item.displayCurrency = scale == null ? nativeCurrency : this.currency;
        if (item.unit === "oz") item.priceScale *= weight.multiplier;
      }

      const lastBar = bars[bars.length - 1];
      const previousBar = bars[bars.length - 2];
      const foundIndex = marketBaseIndex(bars, baseDate);
      item.partialHistory = foundIndex < 0;
      item.baseIndex = item.partialHistory ? 0 : foundIndex;
      item.baseDate = bars[item.baseIndex].date;
      item.lastBar = lastBar;
      item.lastClose = lastBar.close;
      item.price = lastBar.close * item.priceScale;
      item.dayChange = previousBar.close ? (lastBar.close / previousBar.close - 1) * 100 : null;
      const baseClose = bars[item.baseIndex].close;
      item.periodChange = baseClose && item.baseIndex < bars.length - 1 ? (lastBar.close / baseClose - 1) * 100 : null;
      item.windowCloses = bars.slice(item.baseIndex).map((bar) => bar.close);
      item.searchText = (item.name + " " + symbol + " " + (item.subtitle || "")).toLowerCase();
      items.push(item);
      itemBySymbol[symbol] = item;
    });

    this.items = items;
    this.itemBySymbol = itemBySymbol;
    this.today = today;
    this.baseDate = baseDate;
    this.compareSymbols = this.compareSymbols.filter((symbol) => itemBySymbol[symbol]);
    if (!itemBySymbol[this.selectedSymbol]) {
      const first = this.visibleItems()[0] || items[0];
      this.selectedSymbol = first ? first.symbol : null;
    }
  },

  matchesFilters(item) {
    if (this.query && item.searchText.indexOf(this.query) === -1) return false;
    if (item.assetClass === "stock" && this.region && item.region !== this.region) return false;
    return true;
  },

  visibleItems(tabKey) {
    const key = tabKey || this.tab;
    return this.sortItems(this.items.filter((item) => item.assetClass === key && this.matchesFilters(item)));
  },

  sortItems(items) {
    const direction = this.sortDescending ? -1 : 1;
    const valueReaders = {
      name: (item) => item.name.toLowerCase(),
      price: (item) => item.price,
      day: (item) => item.dayChange,
      period: (item) => item.periodChange,
    };
    const valueOf = valueReaders[this.sortKey] || valueReaders.period;
    return items.slice().sort((first, second) => {
      const firstValue = valueOf(first);
      const secondValue = valueOf(second);
      if (firstValue == null && secondValue == null) return 0;
      if (firstValue == null) return 1;
      if (secondValue == null) return -1;
      return (firstValue < secondValue ? -1 : firstValue > secondValue ? 1 : 0) * direction;
    });
  },

  periodLabel() {
    return marketPeriod(this.period).label;
  },

  weightShortLabel() {
    return _wallStreetWeightShortLabel(this.metalWeight);
  },

  // Unit after a price: "/oz", "/bbl", or the native currency when it differs.
  priceUnit(item) {
    if (item.assetClass === "index") return item.isFearGauge ? "" : "PTS";
    let unit = item.displayCurrency || "";
    if (item.assetClass === "commodity" && item.unit) unit += "/" + (item.unit === "oz" ? this.weightShortLabel() : item.unit);
    return unit;
  },

  // ---------- actions ----------

  setPeriod(periodKey) {
    if (this.period === periodKey) return;
    this.period = periodKey;
    this.buildItems();
    this.renderAll();
  },

  setTab(tabKey) {
    this.tab = tabKey;
    const visible = this.visibleItems();
    const selected = this.itemBySymbol[this.selectedSymbol];
    if (visible.length && (!selected || selected.assetClass !== tabKey)) this.selectedSymbol = visible[0].symbol;
    this.compareSymbols = this.compareSymbols.filter((symbol) => symbol !== this.selectedSymbol);
    this.renderScreener();
    this.renderFocus();
    this.renderSelectionMarks();
  },

  select(symbol, options) {
    const item = this.itemBySymbol[symbol];
    if (!item) return;
    this.selectedSymbol = symbol;
    this.compareSymbols = this.compareSymbols.filter((compareSymbol) => compareSymbol !== symbol);
    const reveal = options && options.revealInScreener;
    if (reveal && (item.assetClass !== this.tab || !this.matchesFilters(item))) {
      this.tab = item.assetClass;
      if (!this.matchesFilters(item)) {
        this.query = "";
        document.getElementById("market-search").value = "";
        if (item.assetClass === "stock" && this.region && item.region !== this.region) this.region = "";
      }
    }
    this.renderScreener(reveal);
    this.renderFocus();
    this.renderSelectionMarks();
  },

  toggleCompare(symbol) {
    if (!this.itemBySymbol[symbol] || symbol === this.selectedSymbol) return;
    const position = this.compareSymbols.indexOf(symbol);
    if (position !== -1) {
      this.compareSymbols.splice(position, 1);
      delete this.compareColorBySymbol[symbol];
    } else {
      if (this.compareSymbols.length >= MARKET_COMPARE_LIMIT) {
        App.toast("COMPARE UP TO " + MARKET_COMPARE_LIMIT + " ASSETS");
        return;
      }
      const usedColors = this.compareSymbols.map((compareSymbol) => this.compareColorBySymbol[compareSymbol]);
      this.compareColorBySymbol[symbol] = MARKET_COMPARE_COLORS.find((color) => usedColors.indexOf(color) === -1) || MARKET_COMPARE_COLORS[0];
      this.compareSymbols.push(symbol);
    }
    this.renderScreener();
    this.renderFocus();
  },

  benchmarkFor(item) {
    let candidates = ["^GSPC", "^STOXX50E"];
    if (item.assetClass === "stock" || (item.assetClass === "etf" && item.region !== "US")) {
      candidates = [MARKET_REGION_BENCHMARK[item.region], "^GSPC"];
    } else if (item.assetClass === "crypto") {
      candidates = ["BTC-USD", "^IXIC"];
    } else if (item.assetClass === "commodity") {
      candidates = ["GC=F", "^GSPC"];
    } else if (item.assetClass === "fx") {
      return null;
    } else if (item.isFearGauge) {
      return "^GSPC";
    }
    return candidates.find((symbol) => symbol && symbol !== item.symbol && this.itemBySymbol[symbol]) || null;
  },

  // ---------- rendering ----------

  renderAll() {
    const dateLabel = document.getElementById("market-data-date");
    const syncedDate = this.file && this.file.synced_date;
    dateLabel.textContent = syncedDate ? "MARKET DATA: " + formatDate(syncedDate).toUpperCase() : "MARKET DATA: NO DATA";
    dateLabel.style.color = syncedDate ? "" : "var(--danger)";

    document.getElementById("market-currency").value = this.currency;
    document.getElementById("market-weight").value = this.metalWeight;
    document.getElementById("market-search").value = this.query;
    document.querySelectorAll("#market-period [data-period]").forEach((button) => button.classList.toggle("active", button.dataset.period === this.period));
    document.querySelectorAll(".market-period-tag").forEach((tag) => (tag.textContent = this.periodLabel()));

    const nodata = document.getElementById("market-nodata");
    nodata.innerHTML = this.items.length ? "" : '<div class="card-gta"><div class="card-gta-body"><div class="empty-state" style="display:block">NO MARKET DATA — PRESS RESYNC.</div></div></div>';

    this.renderPulse();
    this.renderScreener();
    this.renderFocus();
    this.renderMovers();
    this.renderBreadth();
    this.renderHeatmap();
  },

  renderSelectionMarks() {
    document.querySelectorAll(".market-pulse-tile, .market-heat-tile").forEach((element) => {
      element.classList.toggle("selected", element.dataset.symbol === this.selectedSymbol);
    });
  },

  renderPulse() {
    const pulse = document.getElementById("market-pulse");
    pulse.innerHTML = MARKET_PULSE_SYMBOLS.map((symbol) => {
      const item = this.itemBySymbol[symbol];
      if (!item) return "";
      const selected = symbol === this.selectedSymbol ? " selected" : "";
      const name = MARKET_PULSE_NAMES[symbol] || item.name;
      if (item.isFearGauge) {
        const zone = marketFearZone(item.lastClose);
        return (
          '<div class="market-pulse-tile market-pulse-gauge' + selected + '" data-symbol="' + escapeHtml(symbol) + '" title="VIX: expected S&amp;P 500 swings over the next 30 days. Higher = more fear.">' +
          '<div class="market-pulse-name">' + escapeHtml(name) + "</div>" +
          '<div class="market-pulse-value">' + item.lastClose.toFixed(2) + "</div>" +
          '<div class="market-pulse-change" style="color:' + zone.color + '">' + zone.label + "</div>" +
          "</div>"
        );
      }
      const unit = item.assetClass === "index" ? "" : this.priceUnit(item);
      return (
        '<div class="market-pulse-tile' + selected + '" data-symbol="' + escapeHtml(symbol) + '">' +
        '<div class="market-pulse-name">' + escapeHtml(name) + "</div>" +
        '<div class="market-pulse-value">' + marketFormatPrice(item.price) + (unit ? '<span class="market-unit"> ' + escapeHtml(unit) + "</span>" : "") + "</div>" +
        '<div class="market-pulse-change ' + marketDirectionClass(item.periodChange) + '">' + marketArrow(item.periodChange) + marketFormatPercent(item.periodChange) + "</div>" +
        marketSparkline(item.windowCloses, "market-pulse-spark") +
        "</div>"
      );
    }).join("");
  },

  renderScreener(scrollToSelected) {
    // Tabs, with how many rows each would show for the current search.
    document.getElementById("market-tabs").innerHTML = MARKET_TABS.map((tab) => {
      const count = this.items.filter((item) => item.assetClass === tab.key && this.matchesFilters(item)).length;
      return '<button type="button" class="market-tab' + (tab.key === this.tab ? " active" : "") + '" data-tab="' + tab.key + '">' + tab.label + '<span class="market-tab-count">' + count + "</span></button>";
    }).join("");

    // Context tools: region for stocks, weight for commodities.
    const regionSelect = document.getElementById("market-region");
    regionSelect.style.display = this.tab === "stock" ? "" : "none";
    if (this.tab === "stock") {
      const counts = {};
      this.items.forEach((item) => {
        if (item.assetClass === "stock") counts[item.region] = (counts[item.region] || 0) + 1;
      });
      const regions = MARKET_REGION_ORDER.filter((region) => counts[region]).concat(Object.keys(counts).filter((region) => MARKET_REGION_ORDER.indexOf(region) === -1));
      regionSelect.innerHTML = '<option value="">ALL REGIONS</option>' + regions.map((region) => '<option value="' + region + '">' + escapeHtml(MARKET_REGION_NAMES[region] || region) + " (" + counts[region] + ")</option>").join("");
      regionSelect.value = this.region;
    }
    document.getElementById("market-weight").style.display = this.tab === "commodity" ? "" : "none";

    // Header.
    const priceLabel = this.tab === "index" ? "LEVEL" : this.tab === "fx" ? "RATE" : "PRICE · " + this.currency;
    const sortHeader = (key, label, extraClass) =>
      '<span class="market-sort' + (this.sortKey === key ? " active" : "") + (extraClass ? " " + extraClass : "") + '" data-sort="' + key + '">' + label + (this.sortKey === key ? (this.sortDescending ? " &#9660;" : " &#9650;") : "") + "</span>";
    document.getElementById("market-table-head").innerHTML =
      "<span></span>" +
      sortHeader("name", "NAME", "market-sort-left") +
      sortHeader("price", priceLabel) +
      sortHeader("day", "1D") +
      sortHeader("period", this.periodLabel()) +
      '<span class="market-head-trend">TREND</span>' +
      "<span></span>";

    // Rows.
    const body = document.getElementById("market-table-body");
    const visible = this.visibleItems();
    if (!visible.length) {
      body.innerHTML = '<div class="empty-state" style="display:block">NO MATCHES' + (this.query ? " FOR “" + escapeHtml(this.query.toUpperCase()) + "”" : "") + ".</div>";
      return;
    }
    body.innerHTML = visible.map((item) => {
      const selected = item.symbol === this.selectedSymbol;
      const compared = this.compareSymbols.indexOf(item.symbol) !== -1;
      const compareColor = this.compareColorBySymbol[item.symbol];
      const unit = this.priceUnit(item);
      const showUnit = unit && unit !== this.currency && item.assetClass !== "index" && item.assetClass !== "fx";
      const partialNote = item.partialHistory ? ' title="HISTORY STARTS ' + escapeHtml(formatDate(item.baseDate).toUpperCase()) + '"' : "";
      return (
        '<div class="market-row' + (selected ? " selected" : "") + '" data-symbol="' + escapeHtml(item.symbol) + '">' +
        '<span class="market-row-badge">' + marketItemBadge(item) + "</span>" +
        '<span class="market-row-name"><span class="market-row-title">' + escapeHtml(item.name) + '</span><span class="market-row-subtitle">' + escapeHtml(item.subtitle || item.symbol) + "</span></span>" +
        '<span class="market-number"><span>' + (item.isFearGauge ? item.lastClose.toFixed(2) : marketFormatPrice(item.price)) + "</span>" + (showUnit ? '<span class="market-unit">' + escapeHtml(unit) + "</span>" : "") + "</span>" +
        '<span class="market-number ' + marketDirectionClass(item.dayChange) + '">' + marketFormatPercent(item.dayChange) + "</span>" +
        '<span class="market-number market-number-strong ' + marketDirectionClass(item.periodChange) + '"' + partialNote + ">" + marketFormatPercent(item.periodChange) + (item.partialHistory ? "*" : "") + "</span>" +
        '<span class="market-row-trend">' + marketSparkline(item.windowCloses, "market-spark") + "</span>" +
        (selected
          ? "<span></span>"
          : '<button type="button" class="market-compare-toggle' + (compared ? " on" : "") + '" data-compare="' + escapeHtml(item.symbol) + '" title="' + (compared ? "REMOVE FROM COMPARISON" : "COMPARE WITH SELECTED") + '"' + (compared ? ' style="color:' + compareColor + ";border-color:" + compareColor + '"' : "") + ">" + (compared ? "&#10003;" : "+") + "</button>") +
        "</div>"
      );
    }).join("");

    if (scrollToSelected) {
      const selectedRow = body.querySelector(".market-row.selected");
      if (selectedRow) body.scrollTop = selectedRow.offsetTop - body.clientHeight / 2 + selectedRow.offsetHeight / 2;
    }
  },

  renderFocus() {
    const head = document.getElementById("market-focus-head");
    const tools = document.getElementById("market-focus-tools");
    const stats = document.getElementById("market-focus-stats");
    const item = this.itemBySymbol[this.selectedSymbol];
    if (!item) {
      head.innerHTML = '<div class="empty-state" style="display:block">SELECT AN ASSET.</div>';
      tools.innerHTML = "";
      stats.innerHTML = "";
      this.destroyChart();
      return;
    }

    // ----- head: what it is, where it is, how it moved -----
    const metaParts = [MARKET_CLASS_LABEL[item.assetClass], item.symbol];
    if (item.region && MARKET_REGION_NAMES[item.region]) metaParts.push(MARKET_REGION_NAMES[item.region]);
    if (item.kind) metaParts.push(item.kind);
    if ((item.assetClass === "stock" || item.assetClass === "etf") && item.displayCurrency !== wallStreetStockCurrency(item.symbol)) {
      metaParts.push("TRADES IN " + wallStreetStockCurrency(item.symbol).toUpperCase());
    }
    const unit = this.priceUnit(item);
    const sinceText = item.partialHistory ? "SINCE LISTING " + formatDate(item.baseDate).toUpperCase() : "SINCE " + formatDate(item.baseDate).toUpperCase();
    head.innerHTML =
      '<div class="market-focus-identity">' +
      '<div class="market-focus-name">' + marketItemBadge(item) + "<span>" + escapeHtml(item.name) + "</span></div>" +
      '<div class="market-focus-meta">' + metaParts.map(escapeHtml).join(" · ") + "</div>" +
      (item.isFearGauge ? '<div class="market-focus-note">THE VIX MEASURES EXPECTED S&amp;P 500 SWINGS OVER THE NEXT 30 DAYS. HIGHER = MORE FEAR. IT IS NOT A MARKET YOU CAN BUY.</div>' : "") +
      "</div>" +
      '<div class="market-focus-quote">' +
      '<div class="market-focus-price">' + (item.isFearGauge ? item.lastClose.toFixed(2) : marketFormatPrice(item.price)) + (unit ? " <small>" + escapeHtml(unit) + "</small>" : "") + "</div>" +
      '<div class="market-focus-change"><span class="' + marketDirectionClass(item.periodChange) + '">' + marketArrow(item.periodChange) + marketFormatPercent(item.periodChange) + "</span> " +
      '<span class="market-focus-since">' + this.periodLabel() + " · " + sinceText + "</span></div>" +
      '<div class="market-focus-day">1D <span class="' + marketDirectionClass(item.dayChange) + '">' + marketFormatPercent(item.dayChange) + "</span> · LAST CLOSE " + formatDate(item.lastBar.date).toUpperCase() + "</div>" +
      "</div>";

    // ----- tools: chart style and comparison -----
    const comparing = this.compareSymbols.length > 0;
    const hasCandles = item.bars.some((bar) => bar.open != null && bar.high != null && bar.low != null);
    const candlesAllowed = !comparing && hasCandles && MARKET_CANDLE_PERIODS.indexOf(this.period) !== -1;
    const mode = candlesAllowed && this.chartMode === "candles" ? "candles" : "line";
    const candlesTitle = comparing ? "TURN COMPARISON OFF TO SEE CANDLES" : !hasCandles ? "NO OPEN/HIGH/LOW DATA" : "CANDLES UP TO 1Y";
    const benchmark = this.benchmarkFor(item);
    const benchmarkItem = benchmark && this.itemBySymbol[benchmark];
    const room = this.compareSymbols.length < MARKET_COMPARE_LIMIT;

    let compareHtml = '<span class="market-compare-label">COMPARE</span>';
    if (comparing) compareHtml += '<span class="market-chip market-chip-fixed"><span class="market-chip-dot" style="background:' + readAccent() + '"></span>' + escapeHtml(item.name) + "</span>";
    this.compareSymbols.forEach((symbol) => {
      compareHtml +=
        '<button type="button" class="market-chip" data-remove="' + escapeHtml(symbol) + '" title="REMOVE">' +
        '<span class="market-chip-dot" style="background:' + this.compareColorBySymbol[symbol] + '"></span>' + escapeHtml(this.itemBySymbol[symbol].name) + '<span class="market-chip-remove">&times;</span></button>';
    });
    if (room && benchmarkItem && this.compareSymbols.indexOf(benchmark) === -1) {
      compareHtml += '<button type="button" class="market-chip market-chip-add" data-add="' + escapeHtml(benchmark) + '">+ VS ' + escapeHtml(MARKET_PULSE_NAMES[benchmark] || benchmarkItem.name) + "</button>";
    }
    if (room) compareHtml += '<span class="market-compare-picker"><input type="text" class="market-compare-input" placeholder="+ ADD ANY ASSET" autocomplete="off"/><div class="market-compare-results"></div></span>';
    if (comparing) compareHtml += '<button type="button" class="market-chip market-chip-clear" data-clear="1">CLEAR</button>';

    tools.innerHTML =
      '<div class="market-mode">' +
      '<span class="perf-btn' + (mode === "line" ? " active" : "") + '" data-mode="line">' + (comparing ? "% CHANGE" : "LINE") + "</span>" +
      '<span class="perf-btn' + (mode === "candles" ? " active" : "") + (candlesAllowed ? "" : " disabled") + '" data-mode="candles" title="' + candlesTitle + '">CANDLES</span>' +
      "</div>" +
      '<div class="market-compare">' + compareHtml + "</div>";
    this.bindFocusTools(tools, item);

    this.renderFocusChart(item, mode);

    // ----- stats: the period in numbers, other horizons, the year's range -----
    const statistics = marketWindowStatistics(item);
    const horizonHtml = MARKET_HORIZONS.map((horizonKey) => {
      const foundIndex = marketBaseIndex(item.bars, marketPeriodBaseDate(horizonKey, this.today));
      const change = foundIndex < 0 || foundIndex >= item.bars.length - 1 ? null : (item.lastClose / item.bars[foundIndex].close - 1) * 100;
      return (
        '<span class="market-horizon' + (horizonKey === this.period ? " active" : "") + '" data-period="' + horizonKey + '" title="SHOW ' + marketPeriod(horizonKey).label + '">' +
        '<span class="market-stat-label">' + marketPeriod(horizonKey).label + "</span>" +
        '<span class="market-horizon-value ' + marketDirectionClass(change) + '">' + marketFormatPercent(change, 1) + "</span></span>"
      );
    }).join("");

    const yearStart = wallStreetDateAddDays(this.today, -365);
    let yearLow = Infinity;
    let yearHigh = -Infinity;
    item.bars.forEach((bar) => {
      if (bar.date <= yearStart) return;
      yearLow = Math.min(yearLow, bar.low != null ? bar.low : bar.close);
      yearHigh = Math.max(yearHigh, bar.high != null ? bar.high : bar.close);
    });
    let rangeHtml = "";
    if (isFinite(yearLow) && isFinite(yearHigh) && yearHigh > yearLow) {
      const position = Math.max(0, Math.min(100, ((item.lastClose - yearLow) / (yearHigh - yearLow)) * 100));
      const fromHigh = (item.lastClose / yearHigh - 1) * 100;
      rangeHtml =
        '<div class="market-range">' +
        '<span class="market-stat-label">52-WEEK RANGE · ' + (fromHigh > -0.05 ? "AT THE HIGH" : marketFormatPercent(fromHigh, 1) + " FROM HIGH") + "</span>" +
        '<div class="market-range-track"><span class="market-range-fill" style="width:' + position.toFixed(1) + '%"></span><span class="market-range-marker" style="left:' + position.toFixed(1) + '%"></span></div>' +
        '<div class="market-range-ends"><span>' + marketFormatPrice(yearLow * item.priceScale) + "</span><span>" + marketFormatPrice(yearHigh * item.priceScale) + "</span></div>" +
        "</div>";
    }

    const statistic = (label, value, className) => '<div class="market-stat"><span class="market-stat-label">' + label + '</span><span class="market-stat-value' + (className ? " " + className : "") + '">' + value + "</span></div>";
    stats.innerHTML =
      '<div class="market-stat-grid">' +
      statistic(this.periodLabel() + " HIGH", marketFormatPrice(statistics.high)) +
      statistic(this.periodLabel() + " LOW", marketFormatPrice(statistics.low)) +
      statistic("MAX DRAWDOWN", statistics.maxDrawdown > 0 ? "-" + statistics.maxDrawdown.toFixed(1) + "%" : "0.0%", statistics.maxDrawdown > 0 ? "market-down" : "") +
      statistic("VOLATILITY / YR", statistics.volatility == null ? "—" : statistics.volatility.toFixed(1) + "%") +
      rangeHtml +
      "</div>" +
      '<div class="market-horizons"><span class="market-horizons-label">RETURNS</span>' + horizonHtml + "</div>";
    stats.querySelectorAll("[data-period]").forEach((element) => (element.onclick = () => this.setPeriod(element.dataset.period)));
  },

  bindFocusTools(tools, item) {
    tools.querySelectorAll("[data-mode]").forEach((button) => {
      button.onclick = () => {
        if (button.classList.contains("disabled")) return;
        if (button.dataset.mode === "line" && this.compareSymbols.length) return;
        this.chartMode = button.dataset.mode;
        this.renderFocus();
      };
    });
    tools.querySelectorAll("[data-remove]").forEach((button) => (button.onclick = () => this.toggleCompare(button.dataset.remove)));
    tools.querySelectorAll("[data-add]").forEach((button) => (button.onclick = () => this.toggleCompare(button.dataset.add)));
    tools.querySelectorAll("[data-clear]").forEach((button) => {
      button.onclick = () => {
        this.compareSymbols = [];
        this.compareColorBySymbol = {};
        this.renderScreener();
        this.renderFocus();
      };
    });

    const input = tools.querySelector(".market-compare-input");
    const results = tools.querySelector(".market-compare-results");
    if (!input || !results) return;
    let matches = [];
    const showResults = () => {
      const query = input.value.trim().toLowerCase();
      matches = this.items
        .filter((candidate) => candidate.symbol !== item.symbol && this.compareSymbols.indexOf(candidate.symbol) === -1)
        .filter((candidate) => !query || candidate.searchText.indexOf(query) !== -1)
        .slice(0, 8);
      results.innerHTML = matches.map((candidate) =>
        '<div class="market-compare-result" data-pick="' + escapeHtml(candidate.symbol) + '"><span>' + escapeHtml(candidate.name) + '</span><span class="market-compare-result-class">' + MARKET_CLASS_LABEL[candidate.assetClass] + "</span></div>",
      ).join("");
      results.classList.toggle("open", matches.length > 0);
    };
    input.oninput = showResults;
    input.onfocus = showResults;
    input.onblur = () => setTimeout(() => results.classList.remove("open"), 120);
    input.onkeydown = (event) => {
      if (event.key === "Enter" && matches.length) this.toggleCompare(matches[0].symbol);
      if (event.key === "Escape") input.blur();
    };
    results.onmousedown = (event) => {
      const pick = event.target.closest("[data-pick]");
      if (!pick) return;
      event.preventDefault();
      this.toggleCompare(pick.dataset.pick);
    };
  },

  destroyChart() {
    if (this.chart) {
      try {
        this.chart.destroy();
      } catch (error) {}
      this.chart = null;
    }
    delete App._charts.wallStreetFocus;
  },

  renderFocusChart(item, mode) {
    this.destroyChart();
    const canvas = document.getElementById("market-focus-chart");
    const empty = document.getElementById("market-focus-chart-empty");
    const windowBars = item.bars.slice(item.baseIndex);
    if (windowBars.length < 2) {
      canvas.style.display = "none";
      empty.style.display = "block";
      return;
    }
    canvas.style.display = "";
    empty.style.display = "none";
    if (this.compareSymbols.length) this.renderCompareChart(item, windowBars, canvas);
    else if (mode === "candles") this.renderCandleChart(item, windowBars, canvas);
    else this.renderLineChart(item, windowBars, canvas);
    // The app destroys every chart it knows of when the route changes.
    App._charts.wallStreetFocus = this.chart;
  },

  renderLineChart(item, windowBars, canvas) {
    const labels = windowBars.map((bar) => bar.date);
    const values = windowBars.map((bar) => bar.close * item.priceScale);
    const up = values[values.length - 1] >= values[0];
    const color = up ? MARKET_UP_COLOR : MARKET_DOWN_COLOR;
    const channels = up ? "51,255,51" : "255,51,51";
    const unit = this.priceUnit(item);
    const long = MARKET_LONG_PERIODS.indexOf(this.period) !== -1;
    this.chart = new Chart(canvas.getContext("2d"), {
      type: "line",
      data: {
        labels,
        datasets: [{
          data: values,
          borderColor: color,
          borderWidth: 1.8,
          pointRadius: 0,
          pointHoverRadius: 3,
          tension: 0.15,
          fill: "start",
          backgroundColor: (context) => {
            const area = context.chart.chartArea;
            if (!area) return "transparent";
            const gradient = context.chart.ctx.createLinearGradient(0, area.top, 0, area.bottom);
            gradient.addColorStop(0, "rgba(" + channels + ",0.22)");
            gradient.addColorStop(1, "rgba(" + channels + ",0)");
            return gradient;
          },
        }],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: { duration: 200 },
        interaction: { mode: "index", intersect: false },
        plugins: {
          legend: { display: false },
          marketBaseline: { value: values[0] },
          tooltip: {
            displayColors: false,
            callbacks: {
              title: (tooltipItems) => formatDate(labels[tooltipItems[0].dataIndex]),
              label: (tooltipItem) => marketFormatPrice(tooltipItem.parsed.y) + (unit ? " " + unit : "") + "  (" + marketFormatPercent((tooltipItem.parsed.y / values[0] - 1) * 100) + ")",
            },
          },
        },
        scales: {
          x: { ticks: Object.assign({}, MARKET_AXIS_TICKS, { maxRotation: 0, autoSkip: true, maxTicksLimit: 7, callback: (index) => marketAxisDate(labels[index], long) }), grid: { color: "#1c1c1c" } },
          y: { position: "right", ticks: Object.assign({}, MARKET_AXIS_TICKS, { callback: (value) => marketFormatAxisPrice(value) }), grid: { color: "#1c1c1c" } },
        },
      },
      plugins: [marketBaselinePlugin],
    });
  },

  renderCompareChart(item, windowBars, canvas) {
    const labels = windowBars.map((bar) => bar.date);
    const long = MARKET_LONG_PERIODS.indexOf(this.period) !== -1;
    const series = [{ item, color: readAccent(), width: 2.4 }].concat(
      this.compareSymbols.map((symbol) => ({ item: this.itemBySymbol[symbol], color: this.compareColorBySymbol[symbol], width: 1.6 })),
    );
    this.chart = new Chart(canvas.getContext("2d"), {
      type: "line",
      data: {
        labels,
        datasets: series.map((entry) => ({
          label: entry.item.name,
          data: marketRelativeSeries(entry.item.bars, labels, this.baseDate),
          borderColor: entry.color,
          backgroundColor: entry.color,
          borderWidth: entry.width,
          pointRadius: 0,
          pointHoverRadius: 3,
          tension: 0.15,
          spanGaps: true,
          fill: false,
        })),
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: { duration: 200 },
        interaction: { mode: "index", intersect: false },
        plugins: {
          legend: { display: false },
          marketBaseline: { value: 0 },
          tooltip: {
            itemSort: (first, second) => second.parsed.y - first.parsed.y,
            callbacks: {
              title: (tooltipItems) => formatDate(labels[tooltipItems[0].dataIndex]),
              label: (tooltipItem) => tooltipItem.dataset.label + ": " + marketFormatPercent(tooltipItem.parsed.y),
            },
          },
        },
        scales: {
          x: { ticks: Object.assign({}, MARKET_AXIS_TICKS, { maxRotation: 0, autoSkip: true, maxTicksLimit: 7, callback: (index) => marketAxisDate(labels[index], long) }), grid: { color: "#1c1c1c" } },
          y: { position: "right", ticks: Object.assign({}, MARKET_AXIS_TICKS, { callback: (value) => marketFormatPercent(value, 0) }), grid: { color: "#1c1c1c" } },
        },
      },
      plugins: [marketBaselinePlugin],
    });
  },

  renderCandleChart(item, windowBars, canvas) {
    const toTimestamp = (date) => new Date(date + "T00:00:00Z").valueOf();
    const scale = item.priceScale;
    const candles = [];
    const volumes = [];
    windowBars.forEach((bar) => {
      const open = bar.open != null ? bar.open : bar.close;
      const high = bar.high != null ? bar.high : bar.close;
      const low = bar.low != null ? bar.low : bar.close;
      candles.push({ x: toTimestamp(bar.date), o: open * scale, h: high * scale, l: low * scale, c: bar.close * scale });
      if (bar.volume != null) volumes.push({ x: toTimestamp(bar.date), y: bar.volume });
    });
    const unit = this.priceUnit(item);
    this.chart = new Chart(canvas.getContext("2d"), {
      type: "candlestick",
      data: {
        datasets: [
          {
            label: item.name,
            data: candles,
            // chartjs-chart-financial maps close<open to `up` and close>open to
            // `down`, so the colors are swapped to keep green=up / red=down.
            backgroundColors: { up: MARKET_DOWN_COLOR, down: MARKET_UP_COLOR, unchanged: "#999999" },
            borderColors: { up: MARKET_DOWN_COLOR, down: MARKET_UP_COLOR, unchanged: "#999999" },
          },
          {
            type: "bar",
            label: "VOLUME",
            data: volumes,
            yAxisID: "yVolume",
            backgroundColor: "rgba(140,140,140,0.28)",
            borderWidth: 0,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: { duration: 200 },
        interaction: { mode: "index", intersect: false },
        plugins: {
          legend: { display: false },
          tooltip: {
            displayColors: false,
            callbacks: {
              title: (tooltipItems) => (tooltipItems[0] ? formatDate(new Date(tooltipItems[0].parsed.x).toISOString().slice(0, 10)) : ""),
              label: (tooltipItem) => {
                if (tooltipItem.datasetIndex === 1) return null;
                const parsed = tooltipItem.parsed;
                return ["O " + marketFormatPrice(parsed.o), "H " + marketFormatPrice(parsed.h), "L " + marketFormatPrice(parsed.l), "C " + marketFormatPrice(parsed.c) + (unit ? " " + unit : "")];
              },
            },
          },
        },
        scales: {
          x: {
            type: "timeseries",
            time: { unit: "day" },
            ticks: Object.assign({}, MARKET_AXIS_TICKS, { maxRotation: 0, maxTicksLimit: 7, callback: (tickValue) => marketAxisDate(new Date(tickValue).toISOString().slice(0, 10), false) }),
            grid: { color: "#1c1c1c" },
          },
          y: { position: "right", ticks: Object.assign({}, MARKET_AXIS_TICKS, { callback: (value) => marketFormatAxisPrice(value) }), grid: { color: "#1c1c1c" } },
          yVolume: {
            type: "linear",
            position: "left",
            beginAtZero: true,
            // Volume bars use the bottom quarter of the chart.
            max: volumes.length ? Math.max.apply(null, volumes.map((volume) => volume.y)) * 4 : 1,
            ticks: { display: false },
            grid: { drawOnChartArea: false, display: false },
          },
        },
      },
    });
  },

  renderMovers() {
    const eligible = this.items.filter((item) => item.assetClass !== "fx" && !item.isFearGauge && !item.isStablecoin && item.periodChange != null);
    const sorted = eligible.slice().sort((first, second) => second.periodChange - first.periodChange);
    const gainers = sorted.slice(0, 6);
    const losers = sorted.slice(-6).reverse();
    // A listing younger than the period says so: its change runs from the listing day.
    const row = (item) =>
      '<div class="market-mover" data-symbol="' + escapeHtml(item.symbol) + '">' +
      '<span class="market-row-badge">' + marketItemBadge(item) + "</span>" +
      '<span class="market-row-name"><span class="market-row-title">' + escapeHtml(item.name) + '</span><span class="market-row-subtitle">' + MARKET_CLASS_LABEL[item.assetClass] + " · " + escapeHtml(item.symbol) +
      (item.partialHistory ? " · SINCE " + escapeHtml(marketAxisDate(item.baseDate, true).toUpperCase()) : "") + "</span></span>" +
      '<span class="market-number market-number-strong ' + marketDirectionClass(item.periodChange) + '">' + marketArrow(item.periodChange) + marketFormatPercent(item.periodChange) + (item.partialHistory ? "*" : "") + "</span>" +
      "</div>";
    document.getElementById("market-movers").innerHTML =
      '<div class="market-movers">' +
      '<div><div class="market-column-title">BEST</div>' + gainers.map(row).join("") + "</div>" +
      '<div><div class="market-column-title">WORST</div>' + losers.map(row).join("") + "</div>" +
      "</div>";
  },

  renderBreadth() {
    const rows = MARKET_TABS.filter((tab) => tab.key !== "fx").map((tab) => {
      const changes = this.items
        .filter((item) => item.assetClass === tab.key && !item.isFearGauge && !item.isStablecoin && item.periodChange != null)
        .map((item) => item.periodChange);
      if (!changes.length) return "";
      const rising = changes.filter((change) => change > 0).length;
      const falling = changes.filter((change) => change < 0).length;
      const median = marketMedian(changes);
      return (
        '<div class="market-breadth-row" data-tab="' + tab.key + '" title="OPEN ' + tab.label + '">' +
        '<span class="market-breadth-label">' + tab.label + "</span>" +
        '<div class="market-breadth-bar"><span class="market-breadth-up" style="width:' + ((rising / changes.length) * 100).toFixed(1) + '%"></span><span class="market-breadth-down" style="width:' + ((falling / changes.length) * 100).toFixed(1) + '%"></span></div>' +
        '<span class="market-breadth-count"><span class="market-up">' + rising + " &#9650;</span> <span class=\"market-down\">" + falling + " &#9660;</span></span>" +
        '<span class="market-number market-number-strong ' + marketDirectionClass(median) + '">' + marketFormatPercent(median) + "</span>" +
        "</div>"
      );
    }).join("");

    let gauge = "";
    const fearGauge = this.itemBySymbol[MARKET_FEAR_GAUGE_SYMBOL];
    if (fearGauge) {
      const level = fearGauge.lastClose;
      const zone = marketFearZone(level);
      const scaleMinimum = 10;
      const scaleMaximum = 45;
      const position = Math.max(0, Math.min(100, ((level - scaleMinimum) / (scaleMaximum - scaleMinimum)) * 100));
      const zoneWidth = (from, to) => (((to - from) / (scaleMaximum - scaleMinimum)) * 100).toFixed(2) + "%";
      gauge =
        '<div class="market-gauge" data-symbol="' + escapeHtml(MARKET_FEAR_GAUGE_SYMBOL) + '" title="OPEN VIX">' +
        '<div class="market-gauge-head"><span class="market-column-title">FEAR GAUGE · VIX</span>' +
        '<span><span class="market-gauge-level" style="color:' + zone.color + '">' + level.toFixed(2) + " " + zone.label + "</span>" +
        ' <span class="market-gauge-change">' + this.periodLabel() + " " + marketFormatPercent(fearGauge.periodChange, 1) + "</span></span></div>" +
        '<div class="market-gauge-track">' +
        '<span style="width:' + zoneWidth(10, 15) + ';background:rgba(51,255,51,0.35)"></span>' +
        '<span style="width:' + zoneWidth(15, 20) + ';background:rgba(170,204,255,0.30)"></span>' +
        '<span style="width:' + zoneWidth(20, 30) + ';background:rgba(255,204,0,0.35)"></span>' +
        '<span style="width:' + zoneWidth(30, 45) + ';background:rgba(255,51,51,0.35)"></span>' +
        '<span class="market-gauge-marker" style="left:' + position.toFixed(1) + '%"></span>' +
        "</div>" +
        '<div class="market-gauge-scale"><span>CALM</span><span>NORMAL</span><span>NERVOUS</span><span>FEARFUL</span></div>' +
        "</div>";
    }

    document.getElementById("market-breadth").innerHTML =
      '<div class="market-breadth-head"><span>CLASS</span><span>RISING VS FALLING</span><span>COUNT</span><span>MEDIAN</span></div>' + rows + gauge;
  },

  renderHeatmap() {
    const stocks = this.items.filter((item) => item.assetClass === "stock");
    const magnitudes = stocks.map((item) => Math.abs(item.periodChange)).filter((value) => isFinite(value)).sort((first, second) => first - second);
    const cap = Math.max(2, magnitudes[Math.floor(magnitudes.length * 0.9)] || 2);
    const byRegion = {};
    stocks.forEach((item) => (byRegion[item.region] = byRegion[item.region] || []).push(item));
    // Countries with the most stocks first; equal counts keep the MARKET_REGION_ORDER order (sort is stable).
    const regions = MARKET_REGION_ORDER.filter((region) => byRegion[region])
      .concat(Object.keys(byRegion).filter((region) => MARKET_REGION_ORDER.indexOf(region) === -1))
      .sort((first, second) => byRegion[second].length - byRegion[first].length);

    document.getElementById("market-heatmap").innerHTML = regions.map((region) => {
      const regionStocks = byRegion[region].slice().sort((first, second) => (second.periodChange == null ? -Infinity : second.periodChange) - (first.periodChange == null ? -Infinity : first.periodChange));
      const median = marketMedian(regionStocks.map((item) => item.periodChange).filter((value) => value != null));
      const tiles = regionStocks.map((item) => {
        const label = /^\d/.test(item.symbol) ? item.name : item.symbol.split(".")[0];
        return (
          '<div class="market-heat-tile' + (item.symbol === this.selectedSymbol ? " selected" : "") + '" data-symbol="' + escapeHtml(item.symbol) + '" style="background:' + marketHeatColor(item.periodChange, cap) + '" title="' + escapeHtml(item.name + " · " + item.symbol + " · " + marketFormatPercent(item.periodChange)) + '">' +
          '<span class="market-heat-symbol">' + escapeHtml(label) + "</span>" +
          '<span class="market-heat-change">' + marketFormatPercent(item.periodChange, 1) + "</span>" +
          "</div>"
        );
      }).join("");
      return (
        '<div class="market-heat-region">' +
        '<div class="market-heat-region-label">' + marketFlagHtml(region) + "<span>" + escapeHtml(MARKET_REGION_NAMES[region] || region) + "</span>" +
        '<span class="market-heat-region-median ' + marketDirectionClass(median) + '">MEDIAN ' + marketFormatPercent(median, 1) + "</span></div>" +
        '<div class="market-heat-tiles">' + tiles + "</div>" +
        "</div>"
      );
    }).join("");

    document.getElementById("market-heat-legend").innerHTML =
      "<span>" + marketFormatPercent(-cap, 0) + "</span>" +
      '<span class="market-heat-legend-bar" style="background:linear-gradient(90deg,' + marketHeatColor(-cap, cap) + "," + marketHeatColor(0, cap) + "," + marketHeatColor(cap, cap) + ')"></span>' +
      "<span>" + marketFormatPercent(cap, 0) + "</span>";
  },
};

// The app's router opens the page through Pages.wallStreet().
Pages.wallStreet = () => MarketView.show();
