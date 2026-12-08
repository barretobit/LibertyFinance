/* ===== Wall Street helpers =====
 *
 * Pure helpers shared by the Wall Street page (market-view.js) and the game:
 * currencies, metal weights, listing regions and FX conversion of the
 * Randata market files.
 */

// Display currencies: each one needs a Randata FX pair against USD (XXXUSD=X).
const _WALL_STREET_CURRENCIES = ["USD", "EUR", "CHF", "GBP", "JPY", "AUD", "CAD", "CNY", "HKD", "NZD", "SEK", "NOK", "DKK", "SGD", "TWD", "INR"];
const _WALL_STREET_CURRENCY_SYMBOL = {
  USD: "$", EUR: "€", CHF: "CHF", GBP: "£", JPY: "¥",
  AUD: "A$", CAD: "C$", CNY: "¥", HKD: "HK$", NZD: "NZ$", SEK: "kr",
  NOK: "kr", DKK: "kr", SGD: "S$", TWD: "NT$",
  KRW: "₩", INR: "₹",
};
const _WALL_STREET_INDEX_CURRENCY = {
  "^GSPC": "USD", "^IXIC": "USD", "^DJI": "USD",
  "^FTSE": "GBP", "^GDAXI": "EUR", "^FCHI": "EUR",
  "^STOXX50E": "EUR", "^N225": "JPY", "^HSI": "HKD",
  "^BVSP": "BRL", "^SSMI": "CHF", "^KS11": "KRW",
};
const _WALL_STREET_FLAG_FILES = {
  'US': 'us', 'UK': 'gb', 'GB': 'gb', 'DE': 'de', 'FR': 'fr', 'JP': 'jp', 'HK': 'hk', 'EU': 'eu', 'CH': 'ch', 'KR': 'kr', 'IT': 'it', 'IN': 'in',
  'ES': 'es', 'DK': 'dk', 'NO': 'no', 'SE': 'se', 'CN': 'cn', 'AU': 'au', 'NZ': 'nz', 'CA': 'ca',
  'NL': 'nl', 'BE': 'be', 'TW': 'tw', 'SA': 'sa', 'SG': 'sg',
};
const _WALL_STREET_GRAMS_PER_TROY_OUNCE = 31.1034768;
const _WALL_STREET_METAL_WEIGHTS = {
  oz: { multiplier: 1, label: "PER OZ" },
  g: { multiplier: 1 / _WALL_STREET_GRAMS_PER_TROY_OUNCE, label: "PER G" },
  "100g": { multiplier: 100 / _WALL_STREET_GRAMS_PER_TROY_OUNCE, label: "PER 100 G" },
  "0.5kg": { multiplier: 500 / _WALL_STREET_GRAMS_PER_TROY_OUNCE, label: "PER 0.5 KG" },
  "1kg": { multiplier: 1000 / _WALL_STREET_GRAMS_PER_TROY_OUNCE, label: "PER KG" },
};

function _wallStreetWeightShortLabel(weight) {
  if (weight === "oz") return "oz";
  if (weight === "g") return "g";
  if (weight === "100g") return "100 g";
  if (weight === "0.5kg") return "0.5 kg";
  if (weight === "1kg") return "1 kg";
  return weight;
}

// Listing region of a stock or ETF, derived from the exchange suffix. Region
// means the listing venue (and hence the traded currency), so US-listed ADRs
// such as ASML and TSM stay US even though the company is foreign. No suffix
// = US. A Yahoo suffix missing here reads as US and is priced as USD.
const _WALL_STREET_STOCK_SUFFIX_REGION = {
  '.SW': 'CH', '.DE': 'DE', '.T': 'JP', '.KS': 'KR', '.HK': 'HK',
  '.PA': 'FR', '.L': 'GB', '.MI': 'IT', '.NS': 'IN',
  '.MC': 'ES', '.CO': 'DK', '.AS': 'NL', '.BR': 'BE', '.ST': 'SE', '.OL': 'NO',
  '.TO': 'CA', '.AX': 'AU', '.TW': 'TW', '.SS': 'CN', '.SZ': 'CN', '.SR': 'SA', '.SI': 'SG',
};
// Trading currency per listing region (used to convert prices to the display
// currency). KRW and SAR have no Randata FX pair yet, so those fall back to
// showing the native price. GBp is pence: Yahoo quotes London shares, and
// their dividends, in pence, not pounds.
const _WALL_STREET_REGION_CURRENCY = {
  US: 'USD', CH: 'CHF', DE: 'EUR', JP: 'JPY', KR: 'KRW',
  HK: 'HKD', FR: 'EUR', GB: 'GBp', IT: 'EUR', IN: 'INR',
  ES: 'EUR', DK: 'DKK', NL: 'EUR', BE: 'EUR', SE: 'SEK', NO: 'NOK',
  CA: 'CAD', AU: 'AUD', TW: 'TWD', CN: 'CNY', SA: 'SAR', SG: 'SGD',
};
function wallStreetStockRegion(symbol) {
  const upperSymbol = String(symbol || '').toUpperCase();
  for (const suffix in _WALL_STREET_STOCK_SUFFIX_REGION) {
    if (upperSymbol.endsWith(suffix)) return _WALL_STREET_STOCK_SUFFIX_REGION[suffix];
  }
  return 'US';
}
function wallStreetStockCurrency(symbol) {
  return _WALL_STREET_REGION_CURRENCY[wallStreetStockRegion(symbol)] || 'USD';
}

function wallStreetDateAddDays(dateText, days) {
  const date = new Date(dateText + "T00:00:00Z");
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().split("T")[0];
}

// Last bar that actually has a close. Some symbols (e.g. SW/DE stocks) carry a
// trailing intraday bar with a null OHLC, so indexes/values must never read the
// tail blindly.
function wallStreetLastBar(bars) {
  if (!Array.isArray(bars)) return null;
  for (let i = bars.length - 1; i >= 0; i--) {
    if (bars[i] && bars[i].close != null) return bars[i];
  }
  return null;
}

function wallStreetRateMap(data, assets) {
  const usdPerUnit = { USD: 1 };
  (assets || []).forEach((asset) => {
    if (!asset || asset.class !== "fx" || !asset.symbol) return;
    if (!asset.symbol.endsWith("USD=X")) return;
    const base = asset.symbol.slice(0, 3);
    const bars = (data || {})[asset.symbol] || [];
    const lastBar = wallStreetLastBar(bars);
    if (!lastBar) return;
    usdPerUnit[base] = lastBar.close;
  });
  return usdPerUnit;
}

// USD per unit of `currency`, given `usdPerUnitOf(code)` for the currencies
// Randata has FX pairs for. Pence (GBp) have none: they are a hundredth of a GBP.
function wallStreetUsdPerUnit(usdPerUnitOf, currency) {
  if (currency !== 'GBp') return usdPerUnitOf(currency);
  const usdPerPound = usdPerUnitOf('GBP');
  return usdPerPound == null ? null : usdPerPound / 100;
}

function wallStreetCurrencyScale(usdPerUnit, fromCode, toCode) {
  const fromInUsd = wallStreetUsdPerUnit((code) => usdPerUnit[code], fromCode);
  const toInUsd = wallStreetUsdPerUnit((code) => usdPerUnit[code], toCode);
  if (fromInUsd == null || toInUsd == null) return null;
  return fromInUsd / toInUsd;
}
