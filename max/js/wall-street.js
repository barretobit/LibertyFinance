/* ===== Max Wall Street (max/wall-street.html) =====
 *
 * The markets at a glance, every change over the period picked at the top (1D, 1W, 1M, 3M,
 * YTD, 1Y, 5Y, 10Y) and every price in the currency picked in the header (the profile's main
 * currency until another is picked). Three views:
 *   - PULSE: the main markets (S&P 500, Nasdaq, SMI, Euro Stoxx 50, gold, bitcoin), the fear
 *     gauge (the VIX), the assets that rose and fell most, and per class how many rose and fell.
 *   - MARKETS: one class at a time (indexes, stocks, ETFs, commodities, crypto, FX), searched by
 *     name or symbol, stocks and ETFs by listing region, sorted by rise, fall or name. Each row:
 *     a small chart of the last year, the price and the change.
 *   - MINE: the shares the profile's open accounts hold (bought minus sold), what they are worth
 *     and gained over the period, and the assets followed on this device (☆ on an asset).
 * Tap an asset to open it: its price (also in its own currency), its chart with its own period
 * (1M, 3M, YTD, 1Y, 5Y, MAX; point at it, or slide a finger along it, for the close of a day),
 * the chart period's change, high, low, drawdown and volatility, the 52-week range, its returns
 * over every period and the shares held. A phone shows the views or one asset
 * (?asset=<symbol>, kept in the address; the back arrow returns); a computer (900px and wider)
 * both side by side, the S&P 500 when none is picked.
 *
 * Market data: MaxWallStreetStore (js/wall-street-store.js) keeps it on this device, so the page
 * shows the last copy at once and fetches a new one in the background. The figures:
 * MaxWallStreetFigures (js/wall-street-figures.js). The profile (its name, main currency and
 * transactions) comes from the LibertyFinance API; when it cannot be loaded the markets still show.
 * The period, view, class, order, currency picked and the assets followed are kept in this
 * browser (localStorage). Text from Randata or the user is written with textContent only.
 */

(() => {
  const SIGN_IN_PAGE = './';
  const HOME_PAGE = 'home.html';
  const PREFERENCES_KEY = 'liberty-finance-max-wall-street';
  const CURRENCIES = ['CHF', 'EUR', 'USD', 'GBP', 'JPY'];
  const DEFAULT_ASSET = '^GSPC';
  const MOVERS_SHOWN = 5;
  // Chart drawing area, in SVG units; CSS sets its width on screen (same proportions).
  const CHART_WIDTH = 320;
  const CHART_HEIGHT = 130;
  const CHART_PADDING = 6;
  const SPARK_WIDTH = 64;
  const SPARK_HEIGHT = 24;
  // The VIX scale of the fear gauge: 10 at the left, 40 and above at the right.
  const FEAR_LOWEST = 10;
  const FEAR_HIGHEST = 40;
  const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';
  const WIDE_SCREEN = window.matchMedia('(min-width: 900px)');

  const Figures = MaxWallStreetFigures;
  const Store = MaxWallStreetStore;
  const { localToday, money, signedMoney, signedPercent, percent, dayLabel, rangeLabel, smallestShown } = MaxFormat;
  const withoutCents = { cents: false };

  const loadingView = document.getElementById('wall-street-loading');
  const errorView = document.getElementById('wall-street-error');
  const contentView = document.getElementById('wall-street-content');
  const detailView = document.getElementById('asset-detail');
  const backLink = document.getElementById('back-link');
  const currencySelect = document.getElementById('currency-select');
  const searchInput = document.getElementById('market-search');
  const regionSelect = document.getElementById('market-region');
  const sortSelect = document.getElementById('market-sort');
  const followButton = document.getElementById('asset-follow');

  const preferences = readPreferences();
  let profile = null;
  let holdings = [];
  let profileError = null;
  // { overview, fetchedAt } kept or fetched; null until there is one.
  let market = null;
  // 'idle', 'updating' or 'failed' (marketError says why)
  let marketState = 'idle';
  let marketError = null;
  let loading = false;
  let query = '';
  // The asset picked (?asset=<symbol>), or null for the views.
  let selectedSymbol = assetFromAddress();
  let openedHere = false;
  // Daily closes per symbol: { series } once loaded, { error } when they could not be.
  const closesBySymbol = new Map();
  const closesLoading = new Set();
  // The items of the last render, per symbol.
  let itemsBySymbol = new Map();

  // ==================== Preferences ====================

  function readPreferences() {
    let saved = {};
    try {
      saved = JSON.parse(localStorage.getItem(PREFERENCES_KEY) || '{}') || {};
    } catch (error) {
      saved = {};
    }
    const periodKeys = Figures.PERIODS.map((period) => period.key);
    const chartKeys = Figures.CHART_PERIODS.map((period) => period.key);
    const classKeys = Figures.CLASSES.map((assetClass) => assetClass.key);
    return {
      period: periodKeys.includes(saved.period) ? saved.period : '1d',
      chartPeriod: chartKeys.includes(saved.chartPeriod) ? saved.chartPeriod : '1y',
      tab: ['pulse', 'markets', 'mine'].includes(saved.tab) ? saved.tab : 'pulse',
      assetClass: classKeys.includes(saved.assetClass) ? saved.assetClass : 'stock',
      region: typeof saved.region === 'string' ? saved.region : '',
      sort: ['rise', 'fall', 'name'].includes(saved.sort) ? saved.sort : 'rise',
      // null: the profile's main currency.
      currency: CURRENCIES.includes(saved.currency) ? saved.currency : null,
      following: Array.isArray(saved.following) ? saved.following.filter((symbol) => typeof symbol === 'string') : [],
    };
  }

  function savePreferences() {
    try {
      localStorage.setItem(PREFERENCES_KEY, JSON.stringify(preferences));
    } catch (error) {
      // kept for this visit only
    }
  }

  function currency() {
    return preferences.currency || (profile && CURRENCIES.includes(profile.mainCurrency) ? profile.mainCurrency : 'USD');
  }

  // ==================== Navigation ====================

  function goToSignIn() {
    location.replace(SIGN_IN_PAGE);
  }

  function goHome() {
    location.replace(HOME_PAGE);
  }

  function profileIdFromAddress() {
    return Number(new URLSearchParams(location.search).get('profile')) || null;
  }

  function assetFromAddress() {
    return new URLSearchParams(location.search).get('asset') || null;
  }

  function addressFor(symbol) {
    const address = new URLSearchParams(location.search);
    if (symbol) address.set('asset', symbol);
    else address.delete('asset');
    const text = address.toString();
    return location.pathname + (text ? '?' + text : '');
  }

  // A phone opens the asset in place of the views, as a step back can undo; a computer shows it
  // beside them, so the address changes without a new step.
  function openAsset(symbol) {
    if (symbol === selectedSymbol && WIDE_SCREEN.matches) return;
    selectedSymbol = symbol;
    if (WIDE_SCREEN.matches) {
      history.replaceState(null, '', addressFor(symbol));
    } else {
      history.pushState(null, '', addressFor(symbol));
      openedHere = true;
      window.scrollTo(0, 0);
    }
    render();
  }

  function closeAsset() {
    if (openedHere) {
      history.back();
      return;
    }
    selectedSymbol = null;
    history.replaceState(null, '', addressFor(null));
    render();
  }

  // ==================== Helpers ====================

  function element(tagName, className, text) {
    const node = document.createElement(tagName);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function setText(id, text) {
    document.getElementById(id).textContent = text;
  }

  function svgElement(tagName, attributes = {}) {
    const node = document.createElementNS(SVG_NAMESPACE, tagName);
    Object.entries(attributes).forEach(([name, value]) => node.setAttribute(name, String(value)));
    return node;
  }

  // A rise in green, a fall in red, plain when it rounds to zero.
  function colorBySign(target, value) {
    const rounded = value == null ? 0 : Math.round(value * 10) / 10;
    target.classList.toggle('amount-in', rounded > 0);
    target.classList.toggle('amount-out', rounded < 0);
  }

  function changeText(change) {
    return change == null ? '—' : signedPercent(change);
  }

  // Enough decimals for any price: 2, none from 10,000, more below 1 (crypto at fractions of a cent).
  function decimalsFor(value) {
    const size = Math.abs(value);
    if (size >= 10000) return 0;
    if (size >= 1) return 2;
    if (size >= 0.01) return 4;
    return 6;
  }

  const numberFormats = new Map();
  function formatted(value, currencyCode, decimals) {
    const key = (currencyCode || '') + ':' + decimals;
    if (!numberFormats.has(key)) {
      const digits = { minimumFractionDigits: decimals, maximumFractionDigits: decimals };
      let format;
      try {
        format = currencyCode
          ? new Intl.NumberFormat('en-GB', { style: 'currency', currency: currencyCode, currencyDisplay: 'narrowSymbol', ...digits })
          : new Intl.NumberFormat('en-GB', digits);
      } catch (error) {
        const plain = new Intl.NumberFormat('en-GB', digits);
        format = { format: (number) => currencyCode + ' ' + plain.format(number) };
      }
      numberFormats.set(key, format);
    }
    return numberFormats.get(key).format(value);
  }

  // A price: money in its currency, or points and FX rates as plain numbers (FX with 4 decimals).
  function priceText(value, currencyCode, type) {
    if (value == null || !isFinite(value)) return '—';
    const decimals = type === 'fx' ? Math.max(4, decimalsFor(value)) : decimalsFor(value);
    return formatted(value, currencyCode, decimals);
  }

  function periodLabel() {
    return Figures.PERIODS.find((period) => period.key === preferences.period).label;
  }

  function classOf(key) {
    return Figures.CLASSES.find((assetClass) => assetClass.key === key) || null;
  }

  function regionName(region) {
    return Figures.REGION_NAMES[region] || region;
  }

  // ==================== Views ====================

  function showView(view) {
    loadingView.hidden = view !== 'loading';
    errorView.hidden = view !== 'error';
    contentView.hidden = view !== 'content';
  }

  function showLoadError(message) {
    setText('wall-street-error-message', message);
    showView('error');
  }

  function showRefreshError() {
    const message = document.getElementById('refresh-error');
    message.textContent = profileError ? 'Could not load your profile: ' + profileError.message : '';
    message.hidden = !profileError;
  }

  // ==================== Small charts ====================

  // The weekly closes of the last year as a line, green when it ended higher.
  function sparkline(values) {
    const points = (values || []).filter((value) => value > 0);
    const svg = svgElement('svg', { class: 'market-spark', viewBox: '0 0 ' + SPARK_WIDTH + ' ' + SPARK_HEIGHT, 'aria-hidden': 'true', focusable: 'false' });
    if (points.length < 2) return svg;
    const lowest = Math.min(...points);
    const range = Math.max(...points) - lowest || 1;
    const path = points
      .map((value, index) => {
        const x = (index / (points.length - 1)) * SPARK_WIDTH;
        const y = 2 + (1 - (value - lowest) / range) * (SPARK_HEIGHT - 4);
        return (index ? 'L' : 'M') + x.toFixed(1) + ' ' + y.toFixed(1);
      })
      .join(' ');
    svg.classList.add(points[points.length - 1] >= points[0] ? 'trend-up' : 'trend-down');
    svg.append(svgElement('path', { d: path }));
    return svg;
  }

  // ==================== Rows ====================

  // One asset as a row to tap: name and symbol, a small chart of the year, price and change.
  // meta: the line under the name (the symbol and region by default).
  function assetRow(item, { meta, figures } = {}) {
    const listItem = element('li');
    const row = element('button', 'market-row');
    row.type = 'button';
    if (item.symbol === shownSymbol() && WIDE_SCREEN.matches) row.setAttribute('aria-current', 'true');
    const text = element('span', 'market-row-text');
    text.append(element('span', 'market-row-name', item.name), element('span', 'market-row-meta', meta || metaText(item)));
    const numbers = element('span', 'market-row-figures');
    if (figures) numbers.append(...figures);
    else {
      numbers.append(element('span', 'market-row-price', priceText(item.price.value, item.price.currency, item.type)));
      const change = element('span', 'market-row-change', changeText(item.change));
      colorBySign(change, item.change);
      numbers.append(change);
    }
    row.append(text, sparkline(item.asset.weekly), numbers);
    row.addEventListener('click', () => openAsset(item.symbol));
    listItem.append(row);
    return listItem;
  }

  function metaText(item) {
    const parts = [item.symbol];
    if (item.type === 'stock' || item.type === 'etf') parts.push(item.region);
    const unit = Figures.unitOf(item.asset);
    if (unit) parts.push('PER ' + unit.toUpperCase());
    else if (item.type === 'crypto' && item.asset.display) parts.push(item.asset.display);
    return parts.join(' · ');
  }

  // ==================== Rendering ====================

  function shownSymbol() {
    if (selectedSymbol) return selectedSymbol;
    if (!WIDE_SCREEN.matches) return null;
    if (itemsBySymbol.has(DEFAULT_ASSET)) return DEFAULT_ASSET;
    const first = itemsBySymbol.keys().next();
    return first.done ? null : first.value;
  }

  function render() {
    const overview = market && market.overview;
    if (!overview) return;
    const items = Figures.buildItems(overview, preferences.period, currency());
    itemsBySymbol = new Map(items.map((item) => [item.symbol, item]));

    setText('profile-name', profile ? profile.name : 'MAX');
    document.title = 'Wall Street · ' + (profile ? profile.name + ' · ' : '') + 'Liberty Finance';
    renderControls();

    const isDetailView = Boolean(selectedSymbol) && !WIDE_SCREEN.matches;
    contentView.dataset.view = isDetailView ? 'detail' : 'list';
    backLink.setAttribute('aria-label', isDetailView ? 'Back to the markets' : 'Back to the dashboard');

    document.getElementById('pulse-view').hidden = preferences.tab !== 'pulse';
    document.getElementById('markets-view').hidden = preferences.tab !== 'markets';
    document.getElementById('mine-view').hidden = preferences.tab !== 'mine';
    if (preferences.tab === 'pulse') renderPulse(items);
    if (preferences.tab === 'markets') renderMarkets(items);
    if (preferences.tab === 'mine') renderMine(overview);
    renderStatus(overview);

    const symbol = shownSymbol();
    const item = symbol ? itemsBySymbol.get(symbol) : null;
    detailView.hidden = !item;
    if (item) renderDetail(item);
  }

  function renderControls() {
    const code = currency();
    if (!currencySelect.options.length) {
      CURRENCIES.forEach((option) => currencySelect.append(new Option(option, option)));
    }
    currencySelect.value = code;
    document.querySelectorAll('[data-period]').forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.period === preferences.period)));
    document.querySelectorAll('[data-tab]').forEach((button) => {
      const selected = button.dataset.tab === preferences.tab;
      button.setAttribute('aria-pressed', String(selected));
      button.setAttribute('aria-selected', String(selected));
    });
    document.querySelectorAll('[data-class]').forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.class === preferences.assetClass)));
    document.querySelectorAll('[data-chart-period]').forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.chartPeriod === preferences.chartPeriod)));
    sortSelect.value = preferences.sort;
  }

  // ----- PULSE -----

  function renderPulse(items) {
    const cards = Figures.PULSE_SYMBOLS.map((symbol) => itemsBySymbol.get(symbol)).filter(Boolean);
    document.getElementById('pulse-cards').replaceChildren(
      ...cards.map((item) => {
        const listItem = element('li');
        const card = element('button', 'pulse-card');
        card.type = 'button';
        if (item.symbol === shownSymbol() && WIDE_SCREEN.matches) card.setAttribute('aria-current', 'true');
        const change = element('span', 'pulse-card-change', changeText(item.change));
        colorBySign(change, item.change);
        card.append(element('span', 'pulse-card-name', item.name), element('span', 'pulse-card-price', priceText(item.price.value, item.price.currency, item.type)), change);
        card.addEventListener('click', () => openAsset(item.symbol));
        listItem.append(card);
        return listItem;
      }),
    );

    // The VIX: its level and where it sits between calm and fearful.
    const vix = itemsBySymbol.get(Figures.FEAR_GAUGE_SYMBOL);
    const gauge = document.getElementById('fear-gauge');
    const zone = vix ? Figures.fearZone(vix.asset.close) : null;
    gauge.hidden = !zone;
    if (zone) {
      setText('fear-level', vix.asset.close.toFixed(1) + ' · ' + zone.label);
      gauge.dataset.tone = zone.tone;
      const position = (Math.min(FEAR_HIGHEST, Math.max(FEAR_LOWEST, vix.asset.close)) - FEAR_LOWEST) / (FEAR_HIGHEST - FEAR_LOWEST);
      document.getElementById('fear-marker').style.setProperty('--position', String(position));
    }

    const { rises, falls } = Figures.movers(items, MOVERS_SHOWN);
    document.getElementById('movers-rises').replaceChildren(...rises.map((item) => assetRow(item)));
    document.getElementById('movers-falls').replaceChildren(...falls.map((item) => assetRow(item)));

    document.getElementById('breadth-list').replaceChildren(
      ...Figures.breadth(items).map((row) => {
        const total = row.rose + row.fell + row.flat;
        const listItem = element('li', 'breadth-row');
        const bar = element('span', 'breadth-bar');
        bar.setAttribute('aria-hidden', 'true');
        const rose = element('span', 'breadth-rose');
        rose.style.setProperty('--share', String(row.rose / total));
        const fell = element('span', 'breadth-fell');
        fell.style.setProperty('--share', String(row.fell / total));
        bar.append(rose, fell);
        listItem.append(element('span', 'breadth-label', row.label), bar, element('span', 'breadth-count', row.rose + ' ▲ ' + row.fell + ' ▼'));
        return listItem;
      }),
    );
  }

  // ----- MARKETS -----

  function renderMarkets(items) {
    const ofClass = items.filter((item) => item.type === preferences.assetClass);
    const byRegion = preferences.assetClass === 'stock' || preferences.assetClass === 'etf';
    const regions = byRegion ? Figures.regionsOf(ofClass) : [];
    regionSelect.hidden = regions.length < 2;
    regionSelect.replaceChildren(new Option('ALL REGIONS', ''), ...regions.map((region) => new Option(regionName(region), region)));
    const region = regions.includes(preferences.region) ? preferences.region : '';
    regionSelect.value = region;

    const shown = Figures.sortItems(
      ofClass.filter((item) => (!region || !byRegion || item.region === region) && Figures.matches(item, query)),
      preferences.sort,
    );
    document.getElementById('market-list').replaceChildren(...shown.map((item) => assetRow(item)));
    document.getElementById('market-empty').hidden = shown.length > 0;
  }

  // ----- MINE -----

  function renderMine(overview) {
    const code = currency();
    const converter = Figures.createConverter(overview.assets);
    const valued = Figures.valueHoldings(holdings, itemsBySymbol, preferences.period, code, converter);
    setText('holdings-period', periodLabel());
    const totalView = document.getElementById('holdings-total');
    const counted = valued.rows.filter((row) => row.value != null);
    totalView.hidden = counted.length === 0;
    if (counted.length) {
      setText('holdings-value', money(valued.total, code, withoutCents));
      const gainLine = document.getElementById('holdings-gain');
      gainLine.textContent = signedMoney(valued.gain, code, withoutCents) + (valued.gainPercent != null ? ' (' + signedPercent(valued.gainPercent) + ')' : '') + ' ' + periodLabel();
      colorBySign(gainLine, Math.abs(valued.gain) >= smallestShown(false) ? valued.gain : 0);
    }
    document.getElementById('holdings-list').replaceChildren(
      ...valued.rows.map((row) => {
        const sharesText = Number(row.shares.toFixed(4)).toLocaleString('en-GB', { maximumFractionDigits: 4 }) + (row.shares === 1 ? ' SHARE' : ' SHARES');
        if (!row.item) {
          const listItem = element('li', 'market-row market-row-static');
          const text = element('span', 'market-row-text');
          text.append(element('span', 'market-row-name', row.symbol), element('span', 'market-row-meta', sharesText + ' · NOT TRACKED BY RANDATA'));
          listItem.append(text);
          return listItem;
        }
        const figures = [];
        if (row.value != null) {
          figures.push(element('span', 'market-row-price', money(row.value, code, withoutCents)));
          const gain = element('span', 'market-row-change', row.gain != null ? signedMoney(row.gain, code, withoutCents) : '—');
          colorBySign(gain, row.gain != null && Math.abs(row.gain) >= smallestShown(false) ? row.gain : 0);
          figures.push(gain);
        }
        return assetRow(row.item, { meta: sharesText + (row.accountCount > 1 ? ' · ' + row.accountCount + ' ACCOUNTS' : ''), figures: figures.length ? figures : null });
      }),
    );
    const holdingsEmpty = document.getElementById('holdings-empty');
    holdingsEmpty.hidden = valued.rows.length > 0;
    holdingsEmpty.textContent = profile ? 'No shares yet. The stocks and ETFs your investment accounts buy show here.' : 'Your shares show once your profile loads.';

    const followed = preferences.following.map((symbol) => itemsBySymbol.get(symbol)).filter(Boolean);
    document.getElementById('watchlist').replaceChildren(...followed.map((item) => assetRow(item)));
    document.getElementById('watchlist-empty').hidden = followed.length > 0;
  }

  // ----- The line under the views: the day of the prices, and an update on its way or failed -----

  function renderStatus(overview) {
    const status = document.getElementById('market-status');
    const parts = [];
    if (overview.as_of) parts.push('PRICES OF ' + dayLabel(overview.as_of, localToday()).toUpperCase());
    if (marketState === 'updating') parts.push('UPDATING…');
    if (marketState === 'failed') parts.push('COULD NOT UPDATE: ' + marketError.message.toUpperCase());
    status.textContent = parts.join(' · ');
    status.classList.toggle('dashboard-rates-warning', marketState === 'failed');
  }

  // ----- One asset -----

  function renderDetail(item) {
    const asset = item.asset;
    const assetClass = classOf(item.type);
    const kind = [assetClass ? assetClass.one : ''];
    if (item.type === 'stock' || item.type === 'etf') kind.push(regionName(item.region));
    setText('asset-kind', kind.filter(Boolean).join(' · '));
    setText('asset-name', item.name);
    setText('asset-symbol', item.symbol + (asset.name && asset.name.toUpperCase() !== item.name.toUpperCase() ? ' · ' + asset.name : ''));

    const following = preferences.following.includes(item.symbol);
    followButton.setAttribute('aria-pressed', String(following));
    followButton.textContent = following ? '★ FOLLOWING' : '☆ FOLLOW';

    const own = Figures.priceCurrencyOf(asset);
    const ownPrice = asset.close * own.scale;
    setText('asset-price', priceText(item.price.value, item.price.currency, item.type));
    const ownLine = document.getElementById('asset-own-price');
    const showOwn = Figures.isMoney(asset) && (item.price.converted || item.type === 'metal');
    ownLine.hidden = !showOwn;
    if (showOwn) {
      const parts = [];
      const unit = Figures.unitOf(asset);
      if (item.price.converted) parts.push(priceText(ownPrice, own.currency, item.type));
      if (unit) parts.push('PER ' + unit.toUpperCase());
      // Metals by the troy ounce: also by the gram, as Max's metal accounts count.
      if (unit === 'troy ounce') parts.push(priceText(item.price.value / Figures.GRAMS_PER_TROY_OUNCE, item.price.currency, item.type) + ' PER GRAM');
      ownLine.textContent = parts.join(' · ');
    }
    const changeLine = document.getElementById('asset-change');
    changeLine.textContent = changeText(item.change) + ' ' + periodLabel();
    colorBySign(changeLine, item.change);

    renderChart(item);
    renderRange(item);
    renderReturns(item);

    // The shares the profile holds of it.
    const holdingLine = document.getElementById('asset-holding');
    const holding = holdings.find((entry) => entry.symbol === item.symbol);
    holdingLine.hidden = !holding;
    if (holding) {
      const shares = Number(holding.shares.toFixed(4)).toLocaleString('en-GB', { maximumFractionDigits: 4 });
      const value = item.price.currency ? ' · ' + money(holding.shares * item.price.value, item.price.currency, withoutCents) : '';
      holdingLine.textContent = 'YOU HOLD ' + shares + (holding.shares === 1 ? ' SHARE' : ' SHARES') + value;
    }
  }

  function renderRange(item) {
    const asset = item.asset;
    const position = Figures.rangePosition(asset);
    document.getElementById('asset-range').hidden = position == null;
    if (position == null) return;
    // Today's price over today's close: the currency picked, pence to pounds.
    const factor = item.price.value / asset.close;
    document.getElementById('range-marker').style.setProperty('--position', String(position));
    setText('range-low', 'LOW ' + priceText(asset.low_52w * factor, item.price.currency, item.type));
    setText('range-high', 'HIGH ' + priceText(asset.high_52w * factor, item.price.currency, item.type));
  }

  function renderReturns(item) {
    const converter = Figures.createConverter(market.overview.assets);
    document.getElementById('asset-returns').replaceChildren(
      ...Figures.RETURN_PERIODS.map((key) => {
        const change = Figures.changeOf(item.asset, key, currency(), converter);
        const cell = element('div', 'returns-cell');
        const value = element('dd', null, changeText(change));
        colorBySign(value, change);
        cell.append(element('dt', null, key.toUpperCase()), value);
        return cell;
      }),
    );
  }

  // ----- The chart of one asset -----

  function renderChart(item) {
    const box = document.getElementById('asset-chart');
    const note = document.getElementById('asset-chart-note');
    const entry = closesBySymbol.get(item.symbol);
    if (!entry) loadCloses(item.symbol);
    const span = entry && entry.series ? Figures.chartWindow(entry.series, preferences.chartPeriod, item.type) : null;
    const own = Figures.priceCurrencyOf(item.asset);
    const ownCurrency = Figures.isMoney(item.asset) ? own.currency : null;
    const show = (value) => priceText(value * own.scale, ownCurrency, item.type);
    const readout = document.getElementById('asset-readout');

    const figures = { 'asset-chart-change': '—', 'asset-high': '—', 'asset-low': '—', 'asset-drawdown': '—', 'asset-volatility': '—' };
    if (!span) {
      readout.textContent = 'TODAY';
      const hasFailed = Boolean(entry && entry.error);
      box.replaceChildren(element('p', 'asset-chart-message' + (hasFailed ? '' : ' loading-message'), hasFailed ? 'No chart: ' + entry.error.message : 'LOADING THE CHART…'));
      note.textContent = '';
      Object.entries(figures).forEach(([id, text]) => setText(id, text));
      document.getElementById('asset-chart-change').classList.remove('amount-in', 'amount-out');
      return;
    }
    const today = localToday();
    readout.textContent = 'TODAY';
    box.replaceChildren(
      valueChart(item, span, (index) => {
        if (index == null) readout.textContent = 'TODAY';
        else readout.textContent = dayLabel(span.points[index].date, today).toUpperCase() + ' · ' + show(span.points[index].value);
      }),
    );
    note.textContent = rangeLabel(span.points[0].date, span.points[span.points.length - 1].date).toUpperCase() + (ownCurrency ? ' · IN ' + ownCurrency : '');
    setText('asset-chart-change', signedPercent(span.change));
    colorBySign(document.getElementById('asset-chart-change'), span.change);
    setText('asset-high', show(span.high));
    setText('asset-low', show(span.low));
    setText('asset-drawdown', span.drawdown > 0 ? '-' + percent(span.drawdown) : percent(0));
    setText('asset-volatility', span.volatility != null ? percent(span.volatility) : '—');
  }

  function chartPositions(points) {
    const values = points.map((point) => point.value);
    const lowest = Math.min(...values);
    const range = Math.max(...values) - lowest;
    const innerWidth = CHART_WIDTH - 2 * CHART_PADDING;
    const innerHeight = CHART_HEIGHT - 2 * CHART_PADDING;
    // Trading days side by side: weekends and holidays leave no gaps.
    return points.map((point, index) => ({
      x: CHART_PADDING + (index / Math.max(1, points.length - 1)) * innerWidth,
      y: range > 0 ? CHART_PADDING + (1 - (point.value - lowest) / range) * innerHeight : CHART_HEIGHT / 2,
    }));
  }

  // The closes over the chart period: a line over a faint area, a dotted line at the first
  // close and a dot on the last, as the portfolio chart. While the pointer or a finger moves
  // over it (or the arrow keys, once it has focus) a hairline and the dot mark the day under it
  // and showPoint(index) shows its close; showPoint(null) the latest.
  function valueChart(item, span, showPoint) {
    const positions = chartPositions(span.points);
    const first = positions[0];
    const last = positions[positions.length - 1];
    const line = positions.map((position, index) => (index ? 'L' : 'M') + position.x.toFixed(2) + ' ' + position.y.toFixed(2)).join(' ');

    const chart = element('div', 'portfolio-chart asset-chart');
    chart.classList.add(span.change > 0 ? 'trend-up' : span.change < 0 ? 'trend-down' : 'trend-flat');
    chart.tabIndex = 0;
    chart.setAttribute('role', 'img');
    chart.setAttribute('aria-label', item.name + ': ' + signedPercent(span.change) + ' from ' + span.points[0].date + ' to ' + span.points[span.points.length - 1].date);

    const svg = svgElement('svg', { class: 'sparkline', viewBox: '0 0 ' + CHART_WIDTH + ' ' + CHART_HEIGHT, 'aria-hidden': 'true', focusable: 'false' });
    const hairline = svgElement('line', { class: 'sparkline-hairline', y1: 0, y2: CHART_HEIGHT, visibility: 'hidden' });
    const dot = svgElement('circle', { class: 'sparkline-dot', cx: last.x, cy: last.y, r: 3.5 });
    svg.append(
      svgElement('path', { class: 'sparkline-area', d: line + ' L' + last.x.toFixed(2) + ' ' + CHART_HEIGHT + ' L' + first.x.toFixed(2) + ' ' + CHART_HEIGHT + ' Z' }),
      svgElement('line', { class: 'sparkline-start', x1: first.x, x2: CHART_WIDTH - CHART_PADDING, y1: first.y, y2: first.y }),
      svgElement('path', { class: 'sparkline-line', d: line }),
      hairline,
      dot,
    );
    chart.append(svg);

    let shownIndex = null;
    function mark(index) {
      shownIndex = index;
      const position = positions[index == null ? positions.length - 1 : index];
      hairline.setAttribute('x1', position.x);
      hairline.setAttribute('x2', position.x);
      hairline.setAttribute('visibility', index == null ? 'hidden' : 'visible');
      dot.setAttribute('cx', position.x);
      dot.setAttribute('cy', position.y);
      showPoint(index);
    }

    function indexAt(clientX) {
      const box = svg.getBoundingClientRect();
      const x = ((clientX - box.left) / box.width) * CHART_WIDTH;
      const fraction = (x - CHART_PADDING) / (CHART_WIDTH - 2 * CHART_PADDING);
      return Math.min(positions.length - 1, Math.max(0, Math.round(fraction * (positions.length - 1))));
    }

    chart.addEventListener('pointerdown', (event) => mark(indexAt(event.clientX)));
    chart.addEventListener('pointermove', (event) => mark(indexAt(event.clientX)));
    chart.addEventListener('pointerleave', () => mark(null));
    chart.addEventListener('pointercancel', () => mark(null));
    // A finger lifted: back to the latest close. A mouse keeps showing the day under it.
    chart.addEventListener('pointerup', (event) => {
      if (event.pointerType !== 'mouse') mark(null);
    });
    chart.addEventListener('keydown', (event) => {
      const lastIndex = positions.length - 1;
      const current = shownIndex == null ? lastIndex : shownIndex;
      const moves = { ArrowLeft: current - 1, ArrowRight: current + 1, Home: 0, End: lastIndex };
      if (!(event.key in moves)) return;
      event.preventDefault();
      mark(Math.min(lastIndex, Math.max(0, moves[event.key])));
    });
    chart.addEventListener('blur', () => mark(null));
    return chart;
  }

  // ==================== Loading ====================

  async function loadCloses(symbol, force) {
    if (closesLoading.has(symbol)) return;
    closesLoading.add(symbol);
    try {
      closesBySymbol.set(symbol, { series: await Store.closesOf(symbol, { force }) });
    } catch (error) {
      closesBySymbol.set(symbol, { error });
    } finally {
      closesLoading.delete(symbol);
    }
    if (shownSymbol() === symbol) render();
  }

  // The profile: its name, main currency and the shares its accounts hold.
  async function loadProfile(profileId) {
    try {
      const [profiles, accounts, transactions] = await Promise.all([
        ApiClient.listProfiles(),
        ApiClient.listProfileData(profileId, 'accounts'),
        ApiClient.listProfileData(profileId, 'transactions'),
      ]);
      const found = profiles.find((item) => item.id === profileId);
      if (!found) {
        MaxCurrentProfile.save(null);
        goHome();
        return false;
      }
      MaxCurrentProfile.save(profileId);
      profile = found;
      holdings = Figures.profileHoldings(accounts || [], transactions || [], localToday(), MaxValuation.holdingsOf);
      profileError = null;
    } catch (error) {
      if (error.status === 401) {
        goToSignIn();
        return false;
      }
      if (error.status === 404) {
        MaxCurrentProfile.save(null);
        goHome();
        return false;
      }
      // The markets show without it.
      profileError = error;
    }
    return true;
  }

  // A new overview from Randata. force: also when the copy kept is fresh.
  async function updateMarket(force) {
    if (!force && market && market.isFresh) return;
    marketState = 'updating';
    render();
    try {
      market = await Store.fetchOverview();
      marketState = 'idle';
      marketError = null;
    } catch (error) {
      marketState = 'failed';
      marketError = error;
    }
  }

  // refresh: a pull to refresh (fetches everything again).
  async function start(refresh) {
    if (loading) return;
    if (!ApiClient.hasSession()) return goToSignIn();
    const profileId = profileIdFromAddress() || MaxCurrentProfile.read();
    if (!profileId) return goHome();
    loading = true;
    try {
      if (!market) {
        showView('loading');
        market = await Store.savedOverview();
      }
      const profileLoaded = loadProfile(profileId);
      if (!market) {
        loadingView.textContent = 'LOADING THE MARKETS… RANDATA CAN TAKE A MINUTE TO WAKE UP.';
        if (!(await profileLoaded)) return;
        await updateMarket(true);
        if (!market) return showLoadError('The markets could not be loaded: ' + marketError.message);
      } else if (!(await profileLoaded)) {
        return;
      }
      showRefreshError();
      showView('content');
      render();
      Store.keep();
      await updateMarket(Boolean(refresh));
      // A chart that could not load is tried again; a pull asks Randata again for the one shown.
      closesBySymbol.forEach((entry, symbol) => {
        if (entry.error) closesBySymbol.delete(symbol);
      });
      if (refresh && shownSymbol()) closesBySymbol.delete(shownSymbol());
      render();
    } finally {
      loading = false;
    }
  }

  // ==================== Events ====================

  function buildSwitches() {
    document.getElementById('period-switch').replaceChildren(
      ...Figures.PERIODS.map((period) => {
        const button = element('button', 'auth-switch-button', period.label);
        button.type = 'button';
        button.dataset.period = period.key;
        button.setAttribute('aria-label', 'Changes ' + period.name);
        button.addEventListener('click', () => {
          preferences.period = period.key;
          savePreferences();
          render();
        });
        return button;
      }),
    );
    document.getElementById('chart-period-switch').replaceChildren(
      ...Figures.CHART_PERIODS.map((period) => {
        const button = element('button', 'auth-switch-button', period.label);
        button.type = 'button';
        button.dataset.chartPeriod = period.key;
        button.addEventListener('click', () => {
          preferences.chartPeriod = period.key;
          savePreferences();
          render();
        });
        return button;
      }),
    );
    document.getElementById('market-classes').replaceChildren(
      ...Figures.CLASSES.map((assetClass) => {
        const button = element('button', 'market-class', assetClass.label);
        button.type = 'button';
        button.dataset.class = assetClass.key;
        button.addEventListener('click', () => {
          preferences.assetClass = assetClass.key;
          savePreferences();
          render();
        });
        return button;
      }),
    );
  }

  buildSwitches();

  document.querySelectorAll('[data-tab]').forEach((button) => {
    button.addEventListener('click', () => {
      preferences.tab = button.dataset.tab;
      savePreferences();
      render();
    });
  });

  currencySelect.addEventListener('change', () => {
    // The main currency picked again: follow the profile from then on.
    preferences.currency = profile && currencySelect.value === profile.mainCurrency ? null : currencySelect.value;
    savePreferences();
    render();
  });

  searchInput.addEventListener('input', () => {
    query = searchInput.value;
    render();
  });
  regionSelect.addEventListener('change', () => {
    preferences.region = regionSelect.value;
    savePreferences();
    render();
  });
  sortSelect.addEventListener('change', () => {
    preferences.sort = sortSelect.value;
    savePreferences();
    render();
  });

  followButton.addEventListener('click', () => {
    const symbol = shownSymbol();
    if (!symbol) return;
    const index = preferences.following.indexOf(symbol);
    if (index >= 0) preferences.following.splice(index, 1);
    else preferences.following.push(symbol);
    savePreferences();
    render();
  });

  document.getElementById('wall-street-retry').addEventListener('click', () => start(true));

  // The installed app has no browser pull to refresh: pulling the page down fetches it all again.
  MaxPullRefresh.enable({ refresh: () => start(true), isBusy: () => loading });

  // On a phone showing one asset, back goes to the views; otherwise to the dashboard.
  backLink.addEventListener('click', (event) => {
    if (WIDE_SCREEN.matches || !selectedSymbol) return;
    event.preventDefault();
    closeAsset();
  });

  window.addEventListener('popstate', () => {
    selectedSymbol = assetFromAddress();
    openedHere = false;
    render();
  });

  // A phone turned or a window resized across 900px: one view or both.
  WIDE_SCREEN.addEventListener('change', render);

  start(false);
})();
