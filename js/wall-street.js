/* ===== Max Wall Street (wall-street.html) =====
 *
 * The markets at a glance, every change over the period picked at the top (1D, 1W, 1M, 3M,
 * YTD, 1Y, 5Y, 10Y) and every price in the currency picked in the header (the user's main
 * currency until another is picked). Three views:
 *   - PULSE: the main markets (S&P 500, Nasdaq, SMI, Euro Stoxx 50, gold, bitcoin), the fear
 *     gauge (the VIX), the assets that rose and fell most, and per class how many rose and fell.
 *   - MARKETS: one class at a time (indexes, stocks, ETFs, commodities, crypto, FX), stocks and
 *     ETFs by listing region, sorted by rise, fall or name; a search by name or symbol looks in
 *     every class. Each row: a small chart of the last year, the price and the change.
 *   - MINE: the shares the user's open accounts hold (bought minus sold), what they are worth
 *     and gained over the period, and the assets followed on this device (☆ on an asset).
 * Tap an asset to open it: its price (also in its own currency), its chart with its own period
 * (1M, 3M, YTD, 1Y, 5Y, MAX; point at it, or slide a finger along it, for the close of a day),
 * the chart period's change, high, low, drawdown and volatility, the 52-week range, its returns
 * over every period and the shares held. A phone shows the views or one asset
 * (?asset=<symbol>, kept in the address; the back arrow returns); a computer (900px and wider)
 * both side by side, the S&P 500 when none is picked.
 *
 * A laptop or larger (TERMINAL_SCREEN) shows all three views and the asset at once, in panes that
 * scroll on their own. MARKETS is then a table with the change over four periods: click a column
 * to order by it (which also picks its period), again to turn the order around. The chart fills
 * the room it has and has axes; drag over it for the change between two days. Keys: / to search
 * (Enter opens the first one found, Escape clears), up and down to go through the table.
 *
 * Market data: MaxWallStreetStore (js/wall-street-store.js) keeps it on this device, so the page
 * shows the last copy at once and fetches a new one in the background. The figures:
 * MaxWallStreetFigures (js/wall-street-figures.js). The user (their name, main currency and
 * transactions) comes from the LibertyFinance API; when it cannot be loaded the markets still show.
 * The period, view, class, order, currency picked and the assets followed are kept in this
 * browser (localStorage). Text from Randata or the user is written with textContent only.
 */

(() => {
  const { translate, translateCount } = MaxLanguage;
  const SIGN_IN_PAGE = 'sign-in.html';
  const PREFERENCES_KEY = 'liberty-finance-max-wall-street';
  const CURRENCIES = ['CHF', 'EUR', 'USD', 'GBP', 'JPY'];
  const DEFAULT_ASSET = '^GSPC';
  const MOVERS_SHOWN = 5;
  // Chart drawing area, in SVG units; CSS sets its width on screen (same proportions).
  const CHART_FRAME = { width: 320, height: 130, left: 6, right: 6, top: 6, bottom: 6, hasAxes: false };
  // On a laptop: in pixels, as large as its box, with room for the prices and the days.
  const TERMINAL_CHART_MARGINS = { left: 4, right: 66, top: 14, bottom: 24, hasAxes: true };
  const TERMINAL_CHART_LEAST = { width: 280, height: 130 };
  // Going through the table with the keys: an asset's chart loads once it stays this long.
  const KEYS_CHART_DELAY = 250;
  const SPARK_WIDTH = 64;
  const SPARK_HEIGHT = 24;
  // The VIX scale of the fear gauge: 10 at the left, 40 and above at the right.
  const FEAR_LOWEST = 10;
  const FEAR_HIGHEST = 40;
  const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';
  const WIDE_SCREEN = window.matchMedia('(min-width: 900px)');
  // The same condition as in css/wall-street.css.
  const TERMINAL_SCREEN = window.matchMedia('(min-width: 1200px) and (min-height: 600px)');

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
  const periodSwitch = document.getElementById('period-switch');
  const marketList = document.getElementById('market-list');
  const chartBox = document.getElementById('asset-chart');

  const preferences = readPreferences();
  let user = null;
  let holdings = [];
  let userError = null;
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
  // The symbols the MARKETS list shows, in its order.
  let listedSymbols = [];
  let closesTimer = null;
  // The size of the chart box when its chart was drawn.
  let chartBoxSize = '';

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
      // null: the user's main currency.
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
    return preferences.currency || (user && CURRENCIES.includes(user.mainCurrency) ? user.mainCurrency : 'USD');
  }

  // ==================== Navigation ====================

  function goToSignIn() {
    location.replace(SIGN_IN_PAGE);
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

  // A rise in green, a fall in red, plain when it rounds to zero as it is written (changeText()).
  function colorBySign(target, value) {
    const steps = TERMINAL_SCREEN.matches ? 100 : 10;
    const rounded = value == null ? 0 : Math.round(value * steps) / steps;
    target.classList.toggle('amount-in', rounded > 0);
    target.classList.toggle('amount-out', rounded < 0);
  }

  // A laptop has room for two decimals, always written so the columns line up: +4.60%, +224.6%.
  function changeText(change) {
    if (change == null) return '—';
    if (!TERMINAL_SCREEN.matches) return signedPercent(change);
    const size = Math.abs(change);
    const text = formatted(size, null, size >= 1000 ? 0 : size >= 100 ? 1 : 2);
    return (Math.round(size * 100) === 0 ? '' : change > 0 ? '+' : '-') + text + '%';
  }

  // Enough decimals for any price: 2, none from 10,000, more below 1 (crypto at fractions of a cent).
  function decimalsFor(value) {
    const size = Math.abs(value);
    if (size >= 10000) return 0;
    if (size >= 1) return 2;
    if (size >= 0.01) return 4;
    return 6;
  }

  function formatted(value, currencyCode, decimals) {
    const digits = { minimumFractionDigits: decimals, maximumFractionDigits: decimals };
    if (!currencyCode) return MaxFormat.number(value, digits);
    try {
      return MaxFormat.number(value, { style: 'currency', currency: currencyCode, currencyDisplay: 'narrowSymbol', ...digits });
    } catch (error) {
      return currencyCode + ' ' + MaxFormat.number(value, digits);
    }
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

  // What a commodity's price is for: "Per troy ounce".
  function unitText(unit) {
    if (unit === 'troy ounce') return translate('Per troy ounce');
    if (unit === 'pound') return translate('Per pound');
    if (unit === 'barrel') return translate('Per barrel');
    return translate('Per {unit}', { unit });
  }

  function sharesText(shares) {
    return translateCount(shares, '1 share', '{number} shares', { number: MaxFormat.number(shares, { maximumFractionDigits: 4 }) });
  }

  // ==================== Views ====================

  function showView(view) {
    loadingView.hidden = view !== 'loading';
    errorView.hidden = view !== 'error';
    contentView.hidden = view !== 'content';
    if (view !== 'content') periodSwitch.hidden = true;
  }

  function showLoadError(message) {
    setText('wall-street-error-message', message);
    showView('error');
  }

  function showRefreshError() {
    const message = document.getElementById('refresh-error');
    message.textContent = userError ? translate('Could not load your accounts: {reason}', { reason: userError.message }) : '';
    message.hidden = !userError;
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
    const row = rowButton(item, 'market-row');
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
    listItem.append(row);
    return listItem;
  }

  // A button that opens an asset, marked when it is the one shown beside the views.
  function rowButton(item, className) {
    const button = element('button', className);
    button.type = 'button';
    button.dataset.symbol = item.symbol;
    button.title = item.name + ' · ' + item.symbol;
    if (item.symbol === shownSymbol() && WIDE_SCREEN.matches) button.setAttribute('aria-current', 'true');
    button.addEventListener('click', () => openAsset(item.symbol));
    return button;
  }

  // One asset as a line of the laptop's table: name and symbol, price, the change per period. The
  // currency is written only when it is not the one picked.
  function tableRow(item, periods, converter) {
    const listItem = element('li');
    const row = rowButton(item, 'market-row market-row-table');
    const text = element('span', 'market-row-text');
    text.append(element('span', 'market-row-name', item.name), element('span', 'market-row-meta', metaText(item)));
    const priceCurrency = item.price.currency === currency() ? null : item.price.currency;
    row.append(text, element('span', 'market-row-price', priceText(item.price.value, priceCurrency, item.type)));
    periods.forEach((period) => {
      const change = Figures.changeOf(item.asset, period, currency(), converter);
      const cell = element('span', 'market-row-change' + (period === preferences.period ? ' market-cell-picked' : ''), changeText(change));
      colorBySign(cell, change);
      row.append(cell);
    });
    listItem.append(row);
    return listItem;
  }

  function metaText(item) {
    const parts = [item.symbol];
    if (item.type === 'stock' || item.type === 'etf') parts.push(item.region);
    const unit = Figures.unitOf(item.asset);
    if (unit) parts.push(unitText(unit));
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

    if (user) MaxNavigation.showUser({ user });
    document.title = 'Wall Street · Liberty Finance';
    renderControls();
    const focused = focusedRow();

    const isDetailView = Boolean(selectedSymbol) && !WIDE_SCREEN.matches;
    contentView.dataset.view = isDetailView ? 'detail' : 'list';
    backLink.classList.toggle('is-shown', isDetailView);

    periodSwitch.hidden = isDetailView;

    const isShown = (tab) => TERMINAL_SCREEN.matches || preferences.tab === tab;
    document.getElementById('pulse-view').hidden = !isShown('pulse');
    document.getElementById('markets-view').hidden = !isShown('markets');
    document.getElementById('mine-view').hidden = !isShown('mine');
    if (isShown('pulse')) renderPulse(items);
    if (isShown('markets')) renderMarkets(items, overview);
    if (isShown('mine')) renderMine(overview);
    renderStatus(overview);
    if (focused) focused.restore();

    const symbol = shownSymbol();
    const item = symbol ? itemsBySymbol.get(symbol) : null;
    detailView.hidden = !item;
    if (item) renderDetail(item);
  }

  // Drawing a list again replaces its rows: the row that had the focus gets it back.
  function focusedRow() {
    const row = document.activeElement;
    const list = row && row.dataset && row.dataset.symbol ? row.closest('ul') : null;
    if (!list) return null;
    return {
      restore() {
        const replacement = [...list.querySelectorAll('[data-symbol]')].find((button) => button.dataset.symbol === row.dataset.symbol);
        if (replacement) replacement.focus({ preventScroll: true });
      },
    };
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
    document.querySelectorAll('[data-class]').forEach((button) => button.setAttribute('aria-pressed', String(!isSearching() && button.dataset.class === preferences.assetClass)));
    document.querySelectorAll('[data-chart-period]').forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.chartPeriod === preferences.chartPeriod)));
    sortSelect.value = preferences.sort;
  }

  // ----- PULSE -----

  function renderPulse(items) {
    const cards = Figures.PULSE_SYMBOLS.map((symbol) => itemsBySymbol.get(symbol)).filter(Boolean);
    document.getElementById('pulse-cards').replaceChildren(
      ...cards.map((item) => {
        const listItem = element('li');
        const card = rowButton(item, 'pulse-card');
        const change = element('span', 'pulse-card-change', changeText(item.change));
        colorBySign(change, item.change);
        const price = element('span', 'pulse-card-price', priceText(item.price.value, item.price.currency, item.type));
        price.classList.toggle('is-long', price.textContent.length > 9);
        card.append(element('span', 'pulse-card-name', item.name), price, change, sparkline(item.asset.weekly));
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

  function isSearching() {
    return query.trim() !== '';
  }

  // A search looks in every class and region.
  function renderMarkets(items, overview) {
    const ofClass = isSearching() ? items : items.filter((item) => item.type === preferences.assetClass);
    const byRegion = !isSearching() && (preferences.assetClass === 'stock' || preferences.assetClass === 'etf');
    const regions = byRegion ? Figures.regionsOf(ofClass) : [];
    regionSelect.hidden = regions.length < 2;
    regionSelect.replaceChildren(new Option(translate('All Regions'), ''), ...regions.map((region) => new Option(Figures.regionName(region), region)));
    const region = regions.includes(preferences.region) ? preferences.region : '';
    regionSelect.value = region;

    const shown = Figures.sortItems(
      ofClass.filter((item) => (!region || !byRegion || item.region === region) && Figures.matches(item, query)),
      preferences.sort,
    );
    listedSymbols = shown.map((item) => item.symbol);
    if (TERMINAL_SCREEN.matches) {
      const periods = Figures.tablePeriods(preferences.period);
      const converter = Figures.createConverter(overview.assets);
      renderColumns(periods);
      marketList.replaceChildren(...shown.map((item) => tableRow(item, periods, converter)));
    } else {
      marketList.replaceChildren(...shown.map((item) => assetRow(item)));
    }
    document.getElementById('market-empty').hidden = shown.length > 0;
  }

  // The table's column titles. A period: its change orders the table, the largest rise first,
  // then (clicked again) the largest fall. It becomes the period of the whole page.
  function renderColumns(periods) {
    const columns = document.getElementById('market-columns');
    const focusedColumn = columns.contains(document.activeElement) ? document.activeElement.dataset.column : null;
    const column = (key, label, name, isSorted, onClick) => {
      const button = element('button', 'market-column', label + (isSorted && key !== 'name' ? (preferences.sort === 'fall' ? ' ▴' : ' ▾') : ''));
      button.type = 'button';
      button.dataset.column = key;
      button.setAttribute('aria-label', name);
      button.setAttribute('aria-pressed', String(isSorted));
      button.addEventListener('click', () => {
        onClick();
        savePreferences();
        marketList.scrollTop = 0;
        render();
      });
      return button;
    };
    const isMoneyClass = !isSearching() && ['stock', 'etf', 'metal', 'crypto'].includes(preferences.assetClass);
    columns.replaceChildren(
      column('name', translate('Name'), translate('By name'), preferences.sort === 'name', () => {
        preferences.sort = 'name';
      }),
      element('span', 'market-column-price', translate('Price') + (isMoneyClass ? ' ' + currency() : '')),
      ...periods.map((key) => {
        const period = Figures.PERIODS.find((item) => item.key === key);
        const isSorted = preferences.sort !== 'name' && preferences.period === key;
        return column(key, period.label, translate('By change {period}', { period: period.name }), isSorted, () => {
          preferences.sort = isSorted && preferences.sort === 'rise' ? 'fall' : 'rise';
          preferences.period = key;
        });
      }),
    );
    const refocused = focusedColumn && [...columns.children].find((child) => child.dataset.column === focusedColumn);
    if (refocused) refocused.focus({ preventScroll: true });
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
        if (!row.item) {
          const listItem = element('li', 'market-row market-row-static');
          const text = element('span', 'market-row-text');
          text.append(element('span', 'market-row-name', row.symbol), element('span', 'market-row-meta', sharesText(row.shares) + ' · ' + translate('not tracked by Randata')));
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
        return assetRow(row.item, { meta: sharesText(row.shares) + (row.accountCount > 1 ? ' · ' + translateCount(row.accountCount, '1 account', '{count} accounts') : ''), figures: figures.length ? figures : null });
      }),
    );
    const holdingsEmpty = document.getElementById('holdings-empty');
    holdingsEmpty.hidden = valued.rows.length > 0;
    holdingsEmpty.textContent = user ? translate('No shares yet. The stocks and ETFs your investment accounts buy show here.') : translate('Your shares show once your accounts load.');

    const followed = preferences.following.map((symbol) => itemsBySymbol.get(symbol)).filter(Boolean);
    document.getElementById('watchlist').replaceChildren(...followed.map((item) => assetRow(item)));
    document.getElementById('watchlist-empty').hidden = followed.length > 0;
  }

  // ----- The line under the views: the day of the prices, and an update on its way or failed -----

  function renderStatus(overview) {
    const status = document.getElementById('market-status');
    const parts = [];
    if (overview.as_of) parts.push(translate('Prices of {day}', { day: dayLabel(overview.as_of, localToday()) }));
    if (marketState === 'updating') parts.push(translate('Updating…'));
    if (marketState === 'failed') parts.push(translate('Could not update: {reason}', { reason: marketError.message }));
    status.textContent = parts.join(' · ');
    status.classList.toggle('dashboard-rates-warning', marketState === 'failed');
  }

  // ----- One asset -----

  function renderDetail(item) {
    const asset = item.asset;
    const assetClass = classOf(item.type);
    const kind = [assetClass ? assetClass.one : ''];
    if (item.type === 'stock' || item.type === 'etf') kind.push(Figures.regionName(item.region));
    setText('asset-kind', kind.filter(Boolean).join(' · '));
    setText('asset-name', item.name);
    // The full name behind a short one: "S&P 500". Commodities and currencies have only the one.
    const hasFullName = item.type !== 'metal' && item.type !== 'fx';
    setText('asset-symbol', item.symbol + (hasFullName && asset.name && asset.name.toUpperCase() !== item.name.toUpperCase() ? ' · ' + asset.name : ''));

    const following = preferences.following.includes(item.symbol);
    followButton.setAttribute('aria-pressed', String(following));
    followButton.textContent = following ? '★ ' + translate('Following') : '☆ ' + translate('Follow');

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
      if (unit) parts.push(unitText(unit));
      // Metals by the troy ounce: also by the gram, as Max's metal accounts count.
      if (unit === 'troy ounce') parts.push(translate('{price} per gram', { price: priceText(item.price.value / Figures.GRAMS_PER_TROY_OUNCE, item.price.currency, item.type) }));
      ownLine.textContent = parts.join(' · ');
    }
    const changeLine = document.getElementById('asset-change');
    changeLine.textContent = changeText(item.change) + ' ' + periodLabel();
    colorBySign(changeLine, item.change);

    renderChart(item);
    renderRange(item);
    renderReturns(item);

    // The shares the user holds of it.
    const holdingLine = document.getElementById('asset-holding');
    const holding = holdings.find((entry) => entry.symbol === item.symbol);
    holdingLine.hidden = !holding;
    if (holding) {
      const value = item.price.currency ? ' · ' + money(holding.shares * item.price.value, item.price.currency, withoutCents) : '';
      holdingLine.textContent = translate('You hold {shares}', { shares: sharesText(holding.shares) }) + value;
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
    setText('range-low', translate('Low {price}', { price: priceText(asset.low_52w * factor, item.price.currency, item.type) }));
    setText('range-high', translate('High {price}', { price: priceText(asset.high_52w * factor, item.price.currency, item.type) }));
  }

  function renderReturns(item) {
    const converter = Figures.createConverter(market.overview.assets);
    document.getElementById('asset-returns').replaceChildren(
      ...Figures.RETURN_PERIODS.map(({ key, label }) => {
        const change = Figures.changeOf(item.asset, key, currency(), converter);
        const cell = element('div', 'returns-cell');
        const value = element('dd', null, changeText(change));
        colorBySign(value, change);
        cell.append(element('dt', null, label), value);
        return cell;
      }),
    );
  }

  // ----- The chart of one asset -----

  // The drawing area of the chart: on a laptop the pixels of its box.
  function chartFrame() {
    if (!TERMINAL_SCREEN.matches) return CHART_FRAME;
    return {
      ...TERMINAL_CHART_MARGINS,
      width: Math.max(TERMINAL_CHART_LEAST.width, chartBox.clientWidth),
      height: Math.max(TERMINAL_CHART_LEAST.height, chartBox.clientHeight),
    };
  }

  function sizeOfChartBox() {
    return chartBox.clientWidth + 'x' + chartBox.clientHeight;
  }

  function renderChart(item) {
    chartBoxSize = sizeOfChartBox();
    const note = document.getElementById('asset-chart-note');
    const entry = closesBySymbol.get(item.symbol);
    if (!entry && closesTimer == null) loadCloses(item.symbol);
    const span = entry && entry.series ? Figures.chartWindow(entry.series, preferences.chartPeriod, item.type) : null;
    const own = Figures.priceCurrencyOf(item.asset);
    const ownCurrency = Figures.isMoney(item.asset) ? own.currency : null;
    const show = (value) => priceText(value * own.scale, ownCurrency, item.type);
    const readout = document.getElementById('asset-readout');

    const figures = { 'asset-chart-change': '—', 'asset-high': '—', 'asset-low': '—', 'asset-drawdown': '—', 'asset-volatility': '—' };
    if (!span) {
      readout.textContent = translate('Today');
      const hasFailed = Boolean(entry && entry.error);
      chartBox.replaceChildren(element('p', 'asset-chart-message' + (hasFailed ? '' : ' loading-message'), hasFailed ? translate('No chart: {reason}', { reason: entry.error.message }) : translate('Loading the chart…')));
      note.textContent = '';
      Object.entries(figures).forEach(([id, text]) => setText(id, text));
      document.getElementById('asset-chart-change').classList.remove('amount-in', 'amount-out');
      return;
    }
    const today = localToday();
    readout.textContent = translate('Today');
    chartBox.replaceChildren(
      valueChart(item, span, own.scale, (index) => {
        if (index == null) readout.textContent = translate('Today');
        else readout.textContent = dayLabel(span.points[index].date, today) + ' · ' + show(span.points[index].value);
      }),
    );
    note.textContent = rangeLabel(span.points[0].date, span.points[span.points.length - 1].date) + (ownCurrency ? ' · ' + translate('in {currency}', { currency: ownCurrency }) : '');
    setText('asset-chart-change', changeText(span.change));
    colorBySign(document.getElementById('asset-chart-change'), span.change);
    setText('asset-high', show(span.high));
    setText('asset-low', show(span.low));
    setText('asset-drawdown', span.drawdown > 0 ? '-' + percent(span.drawdown) : percent(0));
    setText('asset-volatility', span.volatility != null ? percent(span.volatility) : '—');
  }

  // Where each close sits in the frame, and where any price would.
  function chartPositions(points, frame) {
    const values = points.map((point) => point.value);
    const lowest = Math.min(...values);
    const range = Math.max(...values) - lowest;
    const innerWidth = frame.width - frame.left - frame.right;
    const innerHeight = frame.height - frame.top - frame.bottom;
    const heightOf = (value) => (range > 0 ? frame.top + (1 - (value - lowest) / range) * innerHeight : frame.top + innerHeight / 2);
    // Trading days side by side: weekends and holidays leave no gaps.
    const positions = points.map((point, index) => ({
      x: frame.left + (index / Math.max(1, points.length - 1)) * innerWidth,
      y: heightOf(point.value),
    }));
    return { positions, heightOf };
  }

  function svgText(className, x, y, text, anchor) {
    const node = svgElement('text', { class: className, x, y, 'text-anchor': anchor });
    node.textContent = text;
    return node;
  }

  // The laptop chart's grid: round prices on the right, days below. scale: pence to pounds.
  function chartAxes(span, frame, positions, heightOf, scale) {
    const group = svgElement('g', { class: 'asset-chart-axes' });
    const right = frame.width - frame.right;
    const bottom = frame.height - frame.bottom;
    const { ticks, decimals } = Figures.priceTicks(span.low * scale, span.high * scale, Math.max(2, Math.round((bottom - frame.top) / 48)));
    ticks.forEach((tick) => {
      const y = heightOf(tick / scale);
      group.append(svgElement('line', { class: 'asset-chart-grid', x1: frame.left, x2: right, y1: y, y2: y }), svgText('asset-chart-label', right + 8, y + 4, formatted(tick, null, decimals), 'start'));
    });
    Figures.dateTicks(span.points, Math.max(2, Math.floor((right - frame.left) / 64))).forEach((tick) => {
      const { x } = positions[tick.index];
      if (x < 24 || x > right - 20) return;
      group.append(svgElement('line', { class: 'asset-chart-grid', x1: x, x2: x, y1: frame.top, y2: bottom }), svgText('asset-chart-label', x, frame.height - 6, tick.label, 'middle'));
    });
    return group;
  }

  // What the pointer marks on the laptop chart: a level line with its price on the axis, its day
  // below, and while dragging the change since the day the drag started.
  function chartCursor(item, span, frame, positions, scale) {
    const group = svgElement('g', { class: 'asset-chart-cursor', visibility: 'hidden' });
    const right = frame.width - frame.right;
    const bottom = frame.height - frame.bottom;
    const today = localToday();
    const dayWidth = 92;
    const band = svgElement('rect', { class: 'asset-chart-band', y: frame.top, height: bottom - frame.top });
    const level = svgElement('line', { class: 'sparkline-start', x1: frame.left, x2: right });
    const priceTag = svgElement('rect', { class: 'asset-chart-tag', x: right + 2, width: frame.right - 2, height: 18, rx: 3 });
    const price = svgText('asset-chart-tag-text', right + 8, 0, '', 'start');
    const dayTag = svgElement('rect', { class: 'asset-chart-tag', y: frame.height - 20, width: dayWidth, height: 18, rx: 3 });
    const day = svgText('asset-chart-tag-text', 0, frame.height - 7, '', 'middle');
    const measure = svgText('asset-chart-measure', 0, frame.top + 12, '', 'middle');
    group.append(band, level, priceTag, price, dayTag, day, measure);

    // anchorIndex: the day a drag started on, or null.
    function show(index, anchorIndex) {
      group.setAttribute('visibility', index == null ? 'hidden' : 'visible');
      if (index == null) return;
      const { x, y } = positions[index];
      const point = span.points[index];
      level.setAttribute('y1', y);
      level.setAttribute('y2', y);
      priceTag.setAttribute('y', y - 9);
      price.setAttribute('y', y + 4);
      price.textContent = priceText(point.value * scale, null, item.type);
      const dayCenter = Math.min(right - dayWidth / 2, Math.max(frame.left + dayWidth / 2, x));
      dayTag.setAttribute('x', dayCenter - dayWidth / 2);
      day.setAttribute('x', dayCenter);
      day.textContent = dayLabel(point.date, today);

      const isMeasuring = anchorIndex != null && anchorIndex !== index;
      band.setAttribute('width', 0);
      measure.textContent = '';
      if (!isMeasuring) return;
      const from = Math.min(index, anchorIndex);
      const to = Math.max(index, anchorIndex);
      const change = (span.points[to].value / span.points[from].value - 1) * 100;
      band.setAttribute('x', positions[from].x);
      band.setAttribute('width', positions[to].x - positions[from].x);
      measure.setAttribute('x', Math.min(right - 130, Math.max(frame.left + 130, (positions[from].x + positions[to].x) / 2)));
      measure.textContent = changeText(change) + ' · ' + rangeLabel(span.points[from].date, span.points[to].date);
      colorBySign(measure, change);
    }

    return { group, show };
  }

  // The closes over the chart period: a line over a faint area, a dotted line at the first
  // close and a dot on the last, as the portfolio chart. While the pointer or a finger moves
  // over it (or the arrow keys, once it has focus) a hairline and the dot mark the day under it
  // and showPoint(index) shows its close; showPoint(null) the latest. On a laptop it also has
  // axes, and a mouse dragged over it measures the change between two days.
  function valueChart(item, span, scale, showPoint) {
    const frame = chartFrame();
    const { positions, heightOf } = chartPositions(span.points, frame);
    const first = positions[0];
    const last = positions[positions.length - 1];
    const bottom = frame.hasAxes ? frame.height - frame.bottom : frame.height;
    const line = positions.map((position, index) => (index ? 'L' : 'M') + position.x.toFixed(2) + ' ' + position.y.toFixed(2)).join(' ');

    const chart = element('div', 'portfolio-chart asset-chart');
    chart.classList.add(span.change > 0 ? 'trend-up' : span.change < 0 ? 'trend-down' : 'trend-flat');
    chart.tabIndex = 0;
    chart.setAttribute('role', 'img');
    chart.setAttribute('aria-label', translate('{name}: {change}, {days}', { name: item.name, change: signedPercent(span.change), days: rangeLabel(span.points[0].date, span.points[span.points.length - 1].date) }));

    const svg = svgElement('svg', { class: 'sparkline', viewBox: '0 0 ' + frame.width + ' ' + frame.height, 'aria-hidden': 'true', focusable: 'false' });
    const hairline = svgElement('line', { class: 'sparkline-hairline', y1: 0, y2: bottom, visibility: 'hidden' });
    const dot = svgElement('circle', { class: 'sparkline-dot', cx: last.x, cy: last.y, r: 3.5 });
    const cursor = frame.hasAxes ? chartCursor(item, span, frame, positions, scale) : null;
    if (frame.hasAxes) svg.append(chartAxes(span, frame, positions, heightOf, scale));
    svg.append(
      svgElement('path', { class: 'sparkline-area', d: line + ' L' + last.x.toFixed(2) + ' ' + bottom + ' L' + first.x.toFixed(2) + ' ' + bottom + ' Z' }),
      svgElement('line', { class: 'sparkline-start', x1: first.x, x2: frame.width - frame.right, y1: first.y, y2: first.y }),
      svgElement('path', { class: 'sparkline-line', d: line }),
      hairline,
    );
    if (cursor) svg.append(cursor.group);
    svg.append(dot);
    chart.append(svg);

    let shownIndex = null;
    // The day a mouse was pressed on, while it drags over the laptop's chart.
    let anchorIndex = null;
    function mark(index) {
      shownIndex = index;
      if (index == null) anchorIndex = null;
      const position = positions[index == null ? positions.length - 1 : index];
      hairline.setAttribute('x1', position.x);
      hairline.setAttribute('x2', position.x);
      hairline.setAttribute('visibility', index == null ? 'hidden' : 'visible');
      dot.setAttribute('cx', position.x);
      dot.setAttribute('cy', position.y);
      if (cursor) cursor.show(index, anchorIndex);
      showPoint(index);
    }

    function indexAt(clientX) {
      const box = svg.getBoundingClientRect();
      const x = ((clientX - box.left) / box.width) * frame.width;
      const fraction = (x - frame.left) / (frame.width - frame.left - frame.right);
      return Math.min(positions.length - 1, Math.max(0, Math.round(fraction * (positions.length - 1))));
    }

    chart.addEventListener('pointerdown', (event) => {
      const index = indexAt(event.clientX);
      if (cursor && event.pointerType === 'mouse' && event.button === 0) {
        anchorIndex = index;
        chart.setPointerCapture(event.pointerId);
      }
      mark(index);
    });
    chart.addEventListener('pointermove', (event) => mark(indexAt(event.clientX)));
    chart.addEventListener('pointerleave', () => mark(null));
    chart.addEventListener('pointercancel', () => mark(null));
    // A finger lifted: back to the latest close. A mouse keeps showing the day under it.
    chart.addEventListener('pointerup', (event) => {
      anchorIndex = null;
      mark(event.pointerType === 'mouse' ? indexAt(event.clientX) : null);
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

  // The user: their name, main currency and the shares their accounts hold.
  async function loadUser() {
    try {
      const loaded = await ApiClient.loadData(['accounts', 'transactions']);
      user = loaded.user;
      holdings = Figures.userHoldings(loaded.accounts, loaded.transactions, localToday(), MaxValuation.holdingsOf);
      userError = null;
    } catch (error) {
      if (error.status === 401) {
        goToSignIn();
        return false;
      }
      // The markets show without it.
      userError = error;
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
    loading = true;
    try {
      if (!market) {
        showView('loading');
        market = await Store.savedOverview();
      }
      const userLoaded = loadUser();
      if (!market) {
        loadingView.textContent = translate('Loading the markets… Randata can take a moment to wake up.');
        if (!(await userLoaded)) return;
        await updateMarket(true);
        if (!market) return showLoadError(translate('The markets could not be loaded: {reason}', { reason: marketError.message }));
      } else if (!(await userLoaded)) {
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
    periodSwitch.replaceChildren(
      ...Figures.PERIODS.map((period) => {
        const button = element('button', 'period-pick', period.label);
        button.type = 'button';
        button.dataset.period = period.key;
        button.setAttribute('aria-label', translate('Changes {period}', { period: period.name }));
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
        const button = element('button', 'period-pick', period.label);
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
          clearSearch();
          marketList.scrollTop = 0;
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
    // The main currency picked again: follow the user's from then on.
    preferences.currency = user && currencySelect.value === user.mainCurrency ? null : currencySelect.value;
    savePreferences();
    render();
  });

  function clearSearch() {
    query = '';
    searchInput.value = '';
  }

  searchInput.addEventListener('input', () => {
    query = searchInput.value;
    marketList.scrollTop = 0;
    render();
  });
  searchInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && isSearching() && listedSymbols.length) openAsset(listedSymbols[0]);
    if (event.key !== 'Escape') return;
    event.preventDefault();
    clearSearch();
    searchInput.blur();
    render();
  });

  // The next (step 1) or previous (step -1) asset of the table; its first one when the asset shown
  // is not in it. The chart waits until the keys rest, so passing by loads nothing.
  function openNext(step) {
    const index = listedSymbols.indexOf(shownSymbol());
    const symbol = listedSymbols[index < 0 ? 0 : Math.min(listedSymbols.length - 1, Math.max(0, index + step))];
    if (!symbol || symbol === shownSymbol()) return;
    clearTimeout(closesTimer);
    closesTimer = setTimeout(() => {
      closesTimer = null;
      const item = itemsBySymbol.get(shownSymbol());
      if (item && !closesBySymbol.has(item.symbol)) renderChart(item);
    }, KEYS_CHART_DELAY);
    openAsset(symbol);
    const row = marketList.querySelector('[aria-current="true"]');
    if (!row) return;
    row.scrollIntoView({ block: 'nearest' });
    if (marketList.contains(document.activeElement)) row.focus({ preventScroll: true });
  }

  document.addEventListener('keydown', (event) => {
    if (!TERMINAL_SCREEN.matches || contentView.hidden || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.target instanceof HTMLSelectElement) return;
    if (event.key === '/' && event.target !== searchInput) {
      event.preventDefault();
      searchInput.focus();
      searchInput.select();
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      openNext(event.key === 'ArrowDown' ? 1 : -1);
    }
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

  // A phone turned or a window resized across 900px: one view or both. Across the laptop's size:
  // all views or one.
  WIDE_SCREEN.addEventListener('change', render);
  TERMINAL_SCREEN.addEventListener('change', render);

  // Numbers written another way (js/preferences.js).
  MaxPreferences.onChange(render);

  // On a laptop the chart is drawn for the size of its box: again when that changes.
  new ResizeObserver(() => {
    if (!TERMINAL_SCREEN.matches || chartBoxSize === sizeOfChartBox()) return;
    const item = itemsBySymbol.get(shownSymbol());
    if (item && !contentView.hidden) renderChart(item);
  }).observe(chartBox);

  start(false);
})();
