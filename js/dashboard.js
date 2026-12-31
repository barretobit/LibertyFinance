/* ===== Max dashboard (dashboard.html) =====
 *
 * The user's wealth today and over a period: net worth with a chart of it, liquid net worth,
 * the cash flow and investment performance of the period picked (YTD, 3M, 6M, 1Y), one line per
 * portfolio with its value, its gain and a small chart since the start of the year, the
 * performance of each investment account over a period picked in its own card, a line per
 * account to add a transaction to it (UPDATE ACCOUNTS, js/quick-update.js), how far each savings
 * goal is and the month it is likely to be reached (GOALS), a card of the
 * last months and one of the last years, a slide each (EARNING PERFORMANCE, YEARLY
 * PERFORMANCE), each month's surplus and saved over a range picked in its card (SURPLUS AND
 * SAVED TREND), liquid net worth or net worth projected over the next months from past returns
 * and the surplus expected (FORECAST). Which of the cards below net worth show, and in what
 * order, is a preference (js/preferences.js, js/dashboard-cards.js). The numbers come from MaxValuation (js/valuation.js); the exchange rates and metal prices from
 * MaxMarket (js/market.js); money and dates are written by MaxFormat (js/format.js).
 *
 * The page after signing in. No session: the sign in page.
 * The page shows the API data at once; when it needs rates and has no recent copy, it
 * shows the amounts 1:1 meanwhile and draws everything again once Randata answers. The
 * period's investment performance also asks for the rates of the day before each period,
 * when an investment is in another currency or is priced by the market (metal, and accounts with
 * automatic values); today's stand in meanwhile. So does the investments card, when an account is
 * priced by the market, the portfolio charts for each day they draw, the goals card, and the monthly and yearly cards for the end
 * of every month and year they show and of the one before, and the forecast for the past month
 * ends it can use. All of them load when the page opens, so another period, month or range shows
 * its final figures right away. While they load the figures are faded, without a text; a text
 * says so only when rates could not be loaded.
 * Text that comes from the user or the server is written with textContent only.
 *
 * Refresh: pull the page down
 * (js/pull-refresh.js in the installed app; a browser tab has its own, which loads the page
 * again).
 */

(() => {
  const { translate, translateCount, capitalized } = MaxLanguage;
  const SIGN_IN_PAGE = 'sign-in.html';
  const COLLECTIONS = ['portfolios', 'accounts', 'transactions', 'assets', 'asset-history', 'loans', 'incomes', 'expenses', 'goals'];
  // The portfolio charts always cover the year so far, whatever period the period card shows.
  const PORTFOLIO_PERIOD = 'ytd';
  // Portfolio chart drawing area, in SVG units; CSS sets its size on screen (same proportions).
  const SPARKLINE_WIDTH = 96;
  const SPARKLINE_HEIGHT = 32;
  const SPARKLINE_PADDING = 3;
  const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';
  const DAY_MILLISECONDS = 86400000;
  const RENDER_DELAY_MILLISECONDS = 100;
  // Trend and forecast chart drawing area, in SVG units; CSS sets its size on screen (same
  // proportions): a small one on a phone, a large one with amounts on the left and months below
  // on a computer, where the cards are as wide as the page (the same width as in css/app.css).
  const PHONE_CHART = { width: 320, height: 140, left: 6, right: 6, top: 6, bottom: 6, hasAxes: false, dotRadius: 2, markerRadius: 3.5 };
  const COMPUTER_CHART = { width: 660, height: 300, left: 58, right: 14, top: 22, bottom: 44, hasAxes: true, dotRadius: 3, markerRadius: 4.5 };
  // The forecast keeps room on the right for the amount each projection ends on.
  const COMPUTER_FORECAST_CHART = { ...COMPUTER_CHART, right: 64 };
  const COMPUTER_LAYOUT = window.matchMedia('(min-width: 900px)');
  // On a computer: about this many lines across the chart, and at most this many months named below.
  const AXIS_LINES = 4;
  const AXIS_MONTHS = 12;
  // Amounts beside the ends of the projections are at least this far apart (SVG units), or only
  // the neutral one shows.
  const END_LABEL_GAP = 15;
  // The trend draws a dot on each month while it shows this many months at most.
  const TREND_DOTS_UP_TO = 24;

  const loadingView = document.getElementById('dashboard-loading');
  const errorView = document.getElementById('dashboard-error');
  const contentView = document.getElementById('dashboard-content');

  let data = null;
  let rates = null;
  // 'none' (not needed or not asked yet), 'loading', 'failed', 'ready'
  let ratesState = 'none';
  let loading = false;
  // The period shown: one of MaxValuation.PERIODS. The period card and the investments card
  // each have their own.
  let period = MaxPreferences.current().period;
  let investmentsPeriod = period;
  // Net worth has its own too: one of those, or 'max'.
  let wealthPeriod = period;
  // The surplus and saved trend: its range (one of MaxValuation.TREND_RANGES), the month whose
  // figures it shows ('YYYY-MM'; null: the latest of the range) and the months left out of its
  // lines and statistics, kept until the page is left.
  let trendRange = '1y';
  let trendMonth = null;
  const trendLeftOut = new Set();
  // What the forecast is of: one of MaxValuation.FORECAST_SCOPES.
  let forecastScope = MaxValuation.FORECAST_SCOPES[0];
  // How far ahead it goes: one of MaxValuation.FORECAST_RANGES.
  let forecastRange = '12m';
  // Rates of past days, per day ('YYYY-MM-DD'): the day before a period, and the month- and
  // year-ends of the monthly and yearly cards and the forecast. The rates, or null when they could not be loaded
  // (asked again on the next refresh).
  const pastRatesByDay = new Map();
  const pastRatesLoading = new Set();
  // The currencies and metals they were loaded for (MaxMarket.symbolsOf()).
  let pastRatesSymbols = '';
  // The portfolio histories last computed, and what they were computed from: they are
  // computed again only when the data, the rates or the day change.
  let portfolioHistories = { data: null, rates: null, today: null, closesOn: null, histories: null };
  // The same for net worth, over the period picked in its card.
  let netWorthHistory = { portfolios: null, period: null, history: null };
  // What the net worth card shows today, for when the pointer leaves the chart.
  let wealth = null;
  const wealthChart = MaxWealthChart.create(document.getElementById('wealth-chart'), (index) => showWealthDay(index));
  // What metals and shares cost on each day the charts of net worth and the portfolios draw.
  const priceHistory = MaxMarket.createPriceHistory(() => renderSoon());

  // UPDATE ACCOUNTS: a transaction it saved or deleted changes everything the page shows.
  const quickUpdate = MaxQuickUpdate.connect({
    onSaved: (transaction) => changeTransactions([...data.transactions, transaction]),
    onDeleted: (id) => changeTransactions(data.transactions.filter((transaction) => transaction.id !== id)),
    onSignedOut: goToSignIn,
  });

  function changeTransactions(transactions) {
    data = { ...data, transactions };
    render();
    loadPickableRates();
  }

  // ==================== Navigation ====================

  function goToSignIn() {
    location.replace(SIGN_IN_PAGE);
  }

  // ==================== Formatting ====================

  const { localToday, number, smallestShown, money, showLargeMoney, signedMoney, percent, signedPercent, dayLabel, rangeLabel, shortMonthTitle, shortMonthOfYear } = MaxFormat;

  function element(tagName, className, text) {
    const node = document.createElement(tagName);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function setText(id, text) {
    document.getElementById(id).textContent = text;
  }

  // ==================== Views ====================

  function showView(view) {
    loadingView.hidden = view !== 'loading';
    errorView.hidden = view !== 'error';
    contentView.hidden = view !== 'content';
  }

  function showLoadError(error) {
    setText('dashboard-error-message', error.message);
    showView('error');
  }

  // error: why a refresh failed, or null to hide the message.
  function showRefreshError(error) {
    const message = document.getElementById('refresh-error');
    message.textContent = error ? translate('Could not refresh: {reason}', { reason: error.message }) : '';
    message.hidden = !error;
  }

  // ==================== Rendering ====================

  function render() {
    const today = localToday();
    priceHistory.ask(data, today);
    const dashboard = MaxValuation.buildDashboard(data, rates, today);
    const currency = dashboard.mainCurrency;

    setText('today', MaxFormat.longDate(new Date()));
    MaxNavigation.showUser(data);
    document.title = translate('Dashboard') + ' · Liberty Finance';

    renderWealth(dashboard, today);
    renderRatesStatus(dashboard);

    renderPeriod(currency, today);
    renderPortfolios(dashboard, today);
    renderInvestments(today);
    quickUpdate.render(data, dashboard);
    renderGoals(currency, today);
    MaxDashboardCards.layOut(contentView, MaxPreferences.current());
    renderPerformanceCards(currency, today);
    renderTrend(currency, today);
    renderForecast(currency, today);
  }

  // Speaks up only when the amounts are not right yet or cannot be: rates still loading or
  // not loaded (other currencies count 1:1), a currency without a rate, a metal without a
  // price. With all the rates it needs, the page says nothing about them.
  function renderRatesStatus(dashboard) {
    const status = document.getElementById('rates-status');
    const messages = [];
    if (dashboard.needsRates) {
      if (ratesState === 'loading' && !rates) messages.push(translate('Loading exchange rates… Other currencies count 1:1 until then.'));
      else if (!rates) messages.push(translate('Exchange rates could not be loaded: other currencies count 1:1.'));
      else {
        if (dashboard.missingRates.length) messages.push(translate('No rate for {currencies}: counted 1:1.', { currencies: dashboard.missingRates.join(', ') }));
        if (dashboard.missingMetalPrice) messages.push(translate('No metal price: metals use their last trade price.'));
        if (dashboard.missingSharePrices.length) messages.push(translate('No market price for {symbols}: the price of the last trade counts.', { symbols: dashboard.missingSharePrices.join(', ') }));
      }
    }
    status.textContent = messages.join(' ');
    status.hidden = messages.length === 0;
    status.classList.toggle('dashboard-rates-warning', messages.length > 0 && ratesState !== 'loading');
  }

  // ----- Wealth: net worth over the period picked, and liquid net worth -----

  function netWorthHistoryFor(today) {
    // Another object as soon as the data, the rates or the day changed.
    const portfolios = historiesFor(today);
    if (netWorthHistory.portfolios !== portfolios || netWorthHistory.period !== wealthPeriod) {
      netWorthHistory = { portfolios, period: wealthPeriod, history: MaxValuation.buildNetWorthHistory(data, wealthPeriod, rates, today, priceHistory.closesOn()) };
    }
    return netWorthHistory.history;
  }

  function renderWealth(dashboard, today) {
    const { mainCurrency: currency, netWorth, liquidNetWorth } = dashboard;
    const withoutCents = { cents: false };
    const history = netWorthHistoryFor(today);
    wealth = { history, netWorth, currency, today };

    // Without a history there is no period to pick.
    document.querySelector('.dashboard-wealth .period-picker').hidden = !history;
    document.querySelectorAll('[data-wealth-period]').forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.wealthPeriod === wealthPeriod)));
    const label = history
      ? translate('Net worth: {start} on {day}, {end} today', { start: money(history.startValue, currency, withoutCents), day: dayLabel(history.points[0].date, today), end: money(netWorth, currency, withoutCents) })
      : '';
    wealthChart.draw(history ? history.points : [], label);
    showRatesLoading(document.getElementById('wealth-chart'), priceHistory.isLoading());
    showWealthDay(null);

    setText('liquid-net-worth', money(liquidNetWorth, currency, withoutCents));
    const share = netWorth > 0 ? Math.min(100, Math.max(0, (liquidNetWorth / netWorth) * 100)) : null;
    setText('liquid-share', share == null ? '' : percent(Math.round(share)));
    const bar = document.getElementById('liquid-bar');
    bar.hidden = share == null;
    bar.style.setProperty('--goal-percent', (share || 0) + '%');
  }

  // The day pointed at in the chart (an index of its points), or null: today.
  function showWealthDay(index) {
    const { history, netWorth, currency, today } = wealth;
    const isPast = index != null && index < history.points.length - 1;
    const value = isPast ? history.points[index].value : netWorth;
    showLargeMoney(document.getElementById('net-worth'), value, currency);

    // "+CHF 12,300 · +4.2%", and the days it is about. The first day has nothing before it.
    // What the user already had when an account was opened is no change: it is said beside it.
    const started = !history ? 0 : isPast ? history.points[index].started : history.started;
    const base = history ? history.startValue + started : 0;
    const change = history ? value - base : 0;
    const pill = document.getElementById('wealth-change');
    pill.parentElement.hidden = !history;
    pill.hidden = !history || index === 0;
    pill.textContent = signedMoney(change, currency, { cents: false }) + (base > 0 ? ' · ' + signedPercent((change / base) * 100) : '');
    colorBySign(pill, change, smallestShown(false));
    const startedNote = document.getElementById('wealth-started');
    startedNote.hidden = Math.abs(started) < smallestShown(false);
    startedNote.textContent = startedNote.hidden ? '' : translate('Not counting the {amount} you already had when you added it', { amount: money(started, currency, { cents: false }) });
    setText('wealth-dates', !history ? '' : index === 0 ? dayLabel(history.points[0].date, today) : rangeLabel(MaxValuation.periodStart(wealthPeriod, today, data), isPast ? history.points[index].date : today));
  }

  function renderPeriod(currency, today) {
    const startDay = MaxValuation.periodStartDay(period, today);
    const startRates = pastRatesByDay.get(startDay) || null;
    const result = MaxValuation.buildPeriod(data, period, rates, startRates, today);

    document.querySelectorAll('[data-period]').forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.period === period)));
    setText('period-dates', rangeLabel(result.startDate, result.endDate));
    const note = document.getElementById('period-note');
    note.hidden = !result.planYear;
    note.textContent = result.planYear ? translate('No expenses are planned for {year} yet: those of {planYear} count until then.', { year: result.yearWithoutPlan, planYear: result.planYear }) : '';
    const withoutCents = { cents: false };
    setText('period-income', money(result.income, currency, withoutCents));
    setText('period-expenses', money(result.expenses, currency, withoutCents));
    setText('period-saved', money(result.saved, currency, withoutCents));
    setText('period-savings-rate', result.savingsRate == null ? '—' : percent(result.savingsRate));

    // "+CHF 1,234.56 (+2.9%)"; no account included in performance: nothing to show. A gain shows in green, a loss in red.
    const performance = result.performance;
    const hasPerformance = performance.accountCount > 0;
    const performanceValue = document.getElementById('period-performance');
    performanceValue.textContent = hasPerformance
      ? signedMoney(performance.gain, currency, withoutCents) + (performance.percent != null ? ' (' + signedPercent(performance.percent) + ')' : '')
      : '—';
    colorBySign(performanceValue, hasPerformance ? performance.gain : 0, smallestShown(false));

    showStartRates('period-rates', performanceValue, result.startRatesMissing, startDay, today);
  }

  // Whether Randata has not answered yet for some of these days.
  function hasLoadingDays(days) {
    return days.some((day) => !pastRatesByDay.has(day));
  }

  // Figures not final yet: faded when that takes more than a moment (css: .rates-loading).
  function showRatesLoading(figures, isLoading) {
    figures.classList.toggle('rates-loading', isLoading);
    figures.setAttribute('aria-busy', String(isLoading));
  }

  // Says in orange, with messageOf(days), which of the days without rates could not be loaded.
  // Nothing while some still load: a text that comes and goes at once only confuses.
  function showFailedRates(statusId, missingDays, messageOf) {
    // Rates that just arrived, a moment before the page is drawn with them, did not fail.
    const failedDays = hasLoadingDays(missingDays) ? [] : missingDays.filter((day) => !pastRatesByDay.get(day));
    const status = document.getElementById(statusId);
    status.textContent = failedDays.length ? messageOf(failedDays) : '';
    status.hidden = failedDays.length === 0;
    status.classList.toggle('dashboard-rates-warning', failedDays.length > 0);
  }

  // The start value needs the rates of the day before the period; today's stand in until then,
  // in `figures`.
  function showStartRates(statusId, figures, startRatesMissing, startDay, today) {
    const missingDays = startRatesMissing ? [startDay] : [];
    showRatesLoading(figures, hasLoadingDays(missingDays));
    showFailedRates(statusId, missingDays, () => translate('The rates of {day} could not be loaded: today’s stand in for the start value.', { day: dayLabel(startDay, today) }));
  }

  // ----- Investments performance: one line per account that tracks its performance -----

  // An amount or a percent in green when it rose, red when it fell, plain when it rounds to zero.
  function colorBySign(target, value, smallest) {
    target.classList.toggle('amount-in', value >= smallest);
    target.classList.toggle('amount-out', value <= -smallest);
  }

  function renderInvestments(today) {
    const startDay = MaxValuation.periodStartDay(investmentsPeriod, today);
    const result = MaxValuation.buildInvestmentPerformance(data, investmentsPeriod, rates, pastRatesByDay.get(startDay) || null, today);

    document
      .querySelectorAll('[data-investments-period]')
      .forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.investmentsPeriod === investmentsPeriod)));
    setText('investments-dates', rangeLabel(result.startDate, result.endDate));

    // "Fund   +CHF 500   +4.2%": the gain in the account's own currency, then in percent.
    const withoutCents = { cents: false };
    document.getElementById('investment-list').replaceChildren(
      ...result.accounts.map((account) => {
        const row = element('li', 'investment-row');
        const gain = element('span', 'investment-gain', signedMoney(account.gain, account.currency, withoutCents));
        colorBySign(gain, account.gain, smallestShown(false));
        const percentage = element('span', 'investment-percent', account.percent == null ? '—' : signedPercent(account.percent));
        if (account.percent != null) colorBySign(percentage, account.percent, 0.05);
        row.append(element('span', 'investment-name', account.name), gain, percentage);
        return row;
      }),
    );
    document.getElementById('investments-empty').hidden = result.accounts.length > 0;
    showStartRates('investments-rates', document.getElementById('investment-list'), result.startRatesMissing, startDay, today);
  }

  // ----- Portfolios: one line each, with its gain and how its value went since the start of the year -----

  function historiesFor(today) {
    const cached = portfolioHistories;
    const closesOn = priceHistory.closesOn();
    if (cached.data !== data || cached.rates !== rates || cached.today !== today || cached.closesOn !== closesOn) {
      portfolioHistories = { data, rates, today, closesOn, histories: MaxValuation.buildPortfolioHistory(data, PORTFOLIO_PERIOD, rates, today, closesOn) };
    }
    return portfolioHistories.histories;
  }

  function svgElement(tagName, attributes = {}) {
    const node = document.createElementNS(SVG_NAMESPACE, tagName);
    Object.entries(attributes).forEach(([name, value]) => node.setAttribute(name, String(value)));
    return node;
  }

  function dayNumber(date) {
    return Date.parse(date + 'T00:00:00Z') / DAY_MILLISECONDS;
  }

  // Where each point sits in the chart: time across, the lowest value at the bottom and the
  // highest at the top. A line that moves by less than half a unit (amounts are shown whole)
  // is drawn flat, across the middle.
  function sparklinePositions(points) {
    const firstDay = dayNumber(points[0].date);
    const daySpan = Math.max(1, dayNumber(points[points.length - 1].date) - firstDay);
    const values = points.map((point) => point.value);
    const lowest = Math.min(...values);
    const range = Math.max(...values) - lowest;
    const innerWidth = SPARKLINE_WIDTH - 2 * SPARKLINE_PADDING;
    const innerHeight = SPARKLINE_HEIGHT - 2 * SPARKLINE_PADDING;
    return points.map((point) => ({
      x: SPARKLINE_PADDING + ((dayNumber(point.date) - firstDay) / daySpan) * innerWidth,
      y: range >= 0.5 ? SPARKLINE_PADDING + (1 - (point.value - lowest) / range) * innerHeight : SPARKLINE_HEIGHT / 2,
    }));
  }

  // The small chart of one portfolio, in grey as its value also moves with the money put in and
  // taken out: its value line over a faint area, a dotted line at the
  // start value, and a dot on today. While the pointer or a finger moves over it (or the
  // arrow keys, once it has focus), a hairline and the dot mark the day under it, and
  // showPoint(index) puts that day's value in the row; showPoint(null) puts today's back.
  function portfolioChart(portfolio, history, today, showPoint) {
    const points = history.points;
    const positions = sparklinePositions(points);
    const first = positions[0];
    const last = positions[positions.length - 1];
    const line = positions.map((position, index) => (index ? 'L' : 'M') + position.x.toFixed(2) + ' ' + position.y.toFixed(2)).join(' ');

    const chart = element('div', 'portfolio-chart');
    chart.tabIndex = 0;
    chart.setAttribute('role', 'img');
    const currency = data.user.mainCurrency;
    const withoutCents = { cents: false };
    chart.setAttribute(
      'aria-label',
      translate('{name}: {start} on {day}, {end} today', { name: portfolio.name, start: money(history.startValue, currency, withoutCents), day: dayLabel(points[0].date, today), end: money(history.endValue, currency, withoutCents) }),
    );

    const svg = svgElement('svg', { class: 'sparkline', viewBox: '0 0 ' + SPARKLINE_WIDTH + ' ' + SPARKLINE_HEIGHT, 'aria-hidden': 'true', focusable: 'false' });
    const hairline = svgElement('line', { class: 'sparkline-hairline', y1: 0, y2: SPARKLINE_HEIGHT, visibility: 'hidden' });
    const dot = svgElement('circle', { class: 'sparkline-dot', cx: last.x, cy: last.y, r: 2.5 });
    svg.append(
      svgElement('path', { class: 'sparkline-area', d: line + ' L' + last.x.toFixed(2) + ' ' + SPARKLINE_HEIGHT + ' L' + first.x.toFixed(2) + ' ' + SPARKLINE_HEIGHT + ' Z' }),
      svgElement('line', { class: 'sparkline-start', x1: first.x, x2: SPARKLINE_WIDTH - SPARKLINE_PADDING, y1: first.y, y2: first.y }),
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

    // The point nearest to the pointer, across.
    function indexAt(clientX) {
      const box = svg.getBoundingClientRect();
      const x = ((clientX - box.left) / box.width) * SPARKLINE_WIDTH;
      let nearest = 0;
      positions.forEach((position, index) => {
        if (Math.abs(position.x - x) < Math.abs(positions[nearest].x - x)) nearest = index;
      });
      return nearest;
    }

    chart.addEventListener('pointerdown', (event) => mark(indexAt(event.clientX)));
    chart.addEventListener('pointermove', (event) => mark(indexAt(event.clientX)));
    chart.addEventListener('pointerleave', () => mark(null));
    chart.addEventListener('pointercancel', () => mark(null));
    // A finger lifted: back to today. A mouse keeps showing the day under it.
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

  // "+CHF 1,200", what its investments gained, without the money moved in or out; a dash when
  // no account of it tracks its performance.
  function showGain(target, gains, currency) {
    target.textContent = gains ? signedMoney(gains.gain, currency, { cents: false }) : '—';
    colorBySign(target, gains ? gains.gain : 0, smallestShown(false));
  }

  function renderPortfolios(dashboard, today) {
    const currency = dashboard.mainCurrency;
    const withoutCents = { cents: false };
    const histories = historiesFor(today);
    const startRates = pastRatesByDay.get(MaxValuation.periodStartDay(PORTFOLIO_PERIOD, today)) || null;
    const gainsByPortfolio = MaxValuation.portfolioGains(data, MaxValuation.buildInvestmentPerformance(data, PORTFOLIO_PERIOD, rates, startRates, today));
    document.getElementById('portfolio-list').replaceChildren(
      ...dashboard.portfolios.map((portfolio) => {
        const history = histories.get(portfolio.id);
        const row = element('li', 'portfolio-row');
        const figures = element('span', 'portfolio-figures');
        const value = element('span', 'portfolio-value', money(portfolio.value, currency, withoutCents));
        figures.append(value);
        // The name opens the portfolio on the portfolios page.
        const name = element('h3', 'portfolio-name');
        const link = element('a', null, portfolio.name);
        link.href = 'portfolios.html?portfolio=' + portfolio.id;
        name.append(link);
        row.append(name);
        if (history) {
          const gains = gainsByPortfolio.get(portfolio.id);
          const gain = element('span', 'portfolio-gain');
          showGain(gain, gains, currency);
          figures.append(gain);
          // While a day is pointed at: its value and date in place of today's value and the gain.
          const showPoint = (index) => {
            if (index == null) {
              value.textContent = money(portfolio.value, currency, withoutCents);
              showGain(gain, gains, currency);
              return;
            }
            const point = history.points[index];
            value.textContent = money(point.value, currency, withoutCents);
            gain.textContent = dayLabel(point.date, today);
            gain.classList.remove('amount-in', 'amount-out');
          };
          row.append(figures, portfolioChart(portfolio, history, today, showPoint));
        } else {
          row.append(figures);
        }
        return row;
      }),
    );
    document.getElementById('accounts-empty').hidden = dashboard.portfolios.length > 0;
  }

  // ----- Goals: how far each one is, and the month it is likely to be reached -----

  // "5 MONTHS", "1 YEAR 3 MONTHS"
  function monthsText(count) {
    const years = Math.floor(count / 12);
    const months = count % 12;
    return [years && translateCount(years, '1 year', '{count} years'), months && translateCount(months, '1 month', '{count} months')].filter(Boolean).join(' ');
  }

  function goalOutlook(goal) {
    if (goal.outlook === 'reached') return translate('Reached');
    if (goal.allocations.length === 0) return translate('No account funds it');
    if (goal.outlook === 'predicted') return translate('About {month} · in {time}', { month: shortMonthOfYear(goal.reachedMonth), time: monthsText(goal.monthsAhead) });
    if (goal.outlook === 'tooFar') return translate('More than 30 years away');
    return goal.outlook === 'tooEarly' ? translate('Too early to tell') : translate('Not at this pace');
  }

  function goalRow(goal, currency) {
    const item = element('li', 'goal-progress' + (goal.reached ? ' is-reached' : ''));
    const head = element('div', 'goal-row-head');
    head.append(element('span', 'goal-place', '#' + goal.place), element('span', 'goal-name', goal.name), element('span', 'goal-percent', percent(goal.percent)));
    const bar = element('span', 'goal-bar');
    bar.style.setProperty('--goal-percent', goal.percent + '%');
    bar.append(element('span', 'goal-bar-fill'));
    const figures = element('div', 'goal-row-figures');
    const withoutCents = { cents: false };
    figures.append(element('span', '', translate('{amount} of {target}', { amount: money(goal.available, currency, withoutCents), target: money(goal.target, currency, withoutCents) })), element('span', 'goal-outlook', goalOutlook(goal)));
    item.append(head, bar, figures);
    return item;
  }

  function renderGoals(currency, today) {
    const card = document.getElementById('goals-card');
    card.toggleAttribute('data-empty', data.goals.length === 0);
    if (card.hidden) return;
    const forecast = MaxValuation.buildGoalForecast(data, rates, pastRatesByDay, today);
    forecast.ratesDays.forEach((day) => loadPastRatesOf(day, today));
    setText('goals-reached', translate('{count} of {total} reached', { count: forecast.reachedCount, total: forecast.goals.length }));
    const list = document.getElementById('goals-progress');
    list.replaceChildren(...forecast.goals.map((goal) => goalRow(goal, currency)));

    // Where the months come from, when there is one to explain.
    const pace = document.getElementById('goals-pace');
    pace.hidden = forecast.monthsKnown === 0 || forecast.goals.every((goal) => goal.reached);
    const paceValues = { amount: signedMoney(forecast.changePerMonth, currency, { cents: false }) };
    pace.textContent = translateCount(
      forecast.monthsKnown,
      'If the accounts that fund the goals go on as in the last month: {amount} a month together, one-off moves left out. Goal 1 is funded first.',
      'If the accounts that fund the goals go on as in the last {count} months: {amount} a month together, one-off moves left out. Goal 1 is funded first.',
      paceValues,
    );
    showRatesLoading(list, hasLoadingDays(forecast.missingDays));
    showFailedRates('goals-rates', forecast.missingDays, () => translate('Some past prices could not be loaded: today’s stand in, so the months may be off.'));
  }

  // ----- Slides: a card that shows one month or one year at a time -----
  //
  // The slides sit side by side in a track that scrolls across and snaps to each one (css:
  // .slides-track): a finger swipes, a trackpad or the arrow keys (once the track has focus)
  // scroll, and the ‹ › buttons step. The latest slide is on the right and shows first, so
  // swiping right goes back in time. Above the track: the name and dates of the slide shown;
  // below it: a dot per slide. onShow() runs whenever another slide shows.

  function createSlides(root, onShow) {
    const track = root.querySelector('.slides-track');
    const label = root.querySelector('.slides-label');
    const dates = root.querySelector('.slides-dates');
    const dots = root.querySelector('.slides-dots');
    const previousButton = root.querySelector('[data-slide-step="-1"]');
    const nextButton = root.querySelector('[data-slide-step="1"]');
    let slides = [];
    let shownIndex = -1;

    function show(index) {
      shownIndex = index;
      const slide = slides[index];
      label.textContent = slide.label;
      dates.textContent = slide.dates;
      previousButton.disabled = index <= 0;
      nextButton.disabled = index >= slides.length - 1;
      [...dots.children].forEach((dot, dotIndex) => dot.classList.toggle('slides-dot-shown', dotIndex === index));
      // Screen readers read the slide shown only.
      [...track.children].forEach((item, itemIndex) => item.setAttribute('aria-hidden', String(itemIndex !== index)));
      onShow();
    }

    // The slide nearest to where the track is scrolled (each slide's offsetLeft counts from the
    // track: it is position: relative).
    function indexAtScroll() {
      const items = [...track.children];
      const distance = (item) => Math.abs(item.offsetLeft - track.scrollLeft);
      return items.reduce((nearest, item, index) => (distance(item) < distance(items[nearest]) ? index : nearest), 0);
    }

    function scrollToSlide(index, behavior) {
      const item = track.children[index];
      if (item) track.scrollTo({ left: item.offsetLeft, behavior });
    }

    const stepBehavior = () => (MaxPreferences.isCalm() ? 'auto' : 'smooth');
    track.addEventListener(
      'scroll',
      () => {
        const index = indexAtScroll();
        if (slides.length && index !== shownIndex) show(index);
      },
      { passive: true },
    );
    previousButton.addEventListener('click', () => scrollToSlide(shownIndex - 1, stepBehavior()));
    nextButton.addEventListener('click', () => scrollToSlide(shownIndex + 1, stepBehavior()));
    // A track that gets its size (the page shown after loading, the phone turned, the window
    // resized) scrolls back onto the slide shown.
    new ResizeObserver(() => scrollToSlide(shownIndex, 'auto')).observe(track);

    // newSlides: [{ key, label, dates, isLoading, content: [nodes] }], the oldest first. The slide
    // shown stays shown while it is still there, else the latest shows. The same slides as before
    // are filled again in place, so the track does not move. isLoading: its figures are not final
    // yet (see showRatesLoading()).
    function render(newSlides) {
      const shownKey = slides[shownIndex] ? slides[shownIndex].key : null;
      const sameSlides = newSlides.length === slides.length && newSlides.every((slide, index) => slide.key === slides[index].key);
      slides = newSlides;
      if (sameSlides) {
        newSlides.forEach((slide, index) => track.children[index].replaceChildren(...slide.content));
      } else {
        track.replaceChildren(
          ...newSlides.map((slide) => {
            const item = element('li', 'slide awaits-rates');
            item.setAttribute('aria-label', slide.label);
            item.append(...slide.content);
            return item;
          }),
        );
        dots.replaceChildren(...newSlides.map(() => element('span', 'slides-dot')));
      }
      newSlides.forEach((slide, index) => showRatesLoading(track.children[index], slide.isLoading));
      const keptIndex = newSlides.findIndex((slide) => slide.key === shownKey);
      const index = keptIndex >= 0 ? keptIndex : newSlides.length - 1;
      if (!sameSlides) scrollToSlide(index, 'auto');
      show(index);
    }

    return { render, shownKey: () => (slides[shownIndex] ? slides[shownIndex].key : null) };
  }

  // ----- Earning performance and yearly performance: a slide per month and per year -----

  const withoutCents = { cents: false };

  // "NOV" for '2026-11' or '2026-11-30'.
  const monthNumberOf = (date) => Number(date.substring(5, 7));

  // One line of a slide: its label and value. signed: { value, smallest }, the value in green
  // when up and red when down; negative: the same, red when below zero only. change: a second
  // line, set in under the first, with its change against the period before ({ label, text,
  // value, smallest, lowerIsBetter }), green when better and red when worse. Returns the lines.
  function slideFigure(label, text, { signed, negative, change } = {}) {
    const figure = element('div', 'dashboard-figure');
    const value = element('dd', null, text);
    if (signed) colorBySign(value, signed.value, signed.smallest);
    if (negative) value.classList.toggle('amount-out', negative.value <= -negative.smallest);
    figure.append(element('dt', null, label), value);
    if (!change) return [figure];
    const better = change.lowerIsBetter ? -change.value : change.value;
    const [changeFigure] = slideFigure(change.label, change.text, { signed: { value: better, smallest: change.smallest } });
    changeFigure.classList.add('slide-subfigure');
    return [figure, changeFigure];
  }

  function slideSection(title, figures) {
    const section = element('section', 'slide-section');
    const list = element('dl', 'dashboard-figures slide-figures');
    list.append(...figures.flat());
    section.append(element('h4', 'dashboard-label slide-section-title', title), list);
    return section;
  }

  // "VS NOV" and "+CHF 1,200 (+4.1%)"; no change to show: null.
  function moneyChange(change, currency, versus, lowerIsBetter = false) {
    if (!change) return null;
    const share = change.percent != null ? ' (' + signedPercent(change.percent) + ')' : '';
    return { label: versus, text: signedMoney(change.amount, currency, withoutCents) + share, value: change.amount, smallest: smallestShown(false), lowerIsBetter };
  }

  function rateText(value) {
    return value == null ? '—' : percent(value);
  }

  // CASH FLOW, SAVING, INVESTING and WEALTH, the same on a month's slide and a year's.
  // changes: optional lines under income, expenses and surplus rate; returns: the
  // investment returns after GAIN, [label, percent]; versus: what the wealth change compares with.
  function slideContent(slide, currency, { changes = {}, returns, wealthEnd, versus }) {
    const smallestMoney = smallestShown(false);
    const performance = slide.performance;
    const hasInvestments = performance.accountCount > 0;
    const returnFigure = ([label, value]) =>
      slideFigure(label, hasInvestments && value != null ? signedPercent(value) : '—', hasInvestments && value != null ? { signed: { value, smallest: 0.05 } } : {});
    return [
      slideSection(translate('Cash Flow'), [
        slideFigure(translate('Income'), money(slide.income, currency, withoutCents), { change: changes.income }),
        slideFigure(translate('Expenses'), money(slide.expenses, currency, withoutCents), { change: changes.expenses }),
        slideFigure(translate('Surplus'), money(slide.surplus, currency, withoutCents), { negative: { value: slide.surplus, smallest: smallestMoney } }),
        slideFigure(translate('Surplus Rate'), rateText(slide.surplusRate), { negative: { value: slide.surplusRate || 0, smallest: 0.05 }, change: changes.surplusRate }),
      ]),
      slideSection(translate('Saving'), [
        slideFigure(translate('Saved'), money(slide.saved, currency, withoutCents), { negative: { value: slide.saved, smallest: smallestMoney } }),
        slideFigure(translate('Surplus Saved'), rateText(slide.surplusSaved)),
      ]),
      slideSection(translate('Investing'), [
        slideFigure(translate('Gain'), hasInvestments ? signedMoney(performance.gain, currency, withoutCents) : '—', hasInvestments ? { signed: { value: performance.gain, smallest: smallestMoney } } : {}),
        ...returns.map(returnFigure),
      ]),
      slideSection(translate('Wealth') + ' · ' + (slide.isRunning ? translate('Today') : wealthEnd), [
        slideFigure(translate('Net Worth'), money(slide.netWorth, currency, withoutCents), { negative: { value: slide.netWorth, smallest: smallestMoney }, change: moneyChange(slide.netWorthChange, currency, versus) }),
        slideFigure(translate('Liquid Net Worth'), money(slide.liquidNetWorth, currency, withoutCents), {
          negative: { value: slide.liquidNetWorth, smallest: smallestMoney },
          change: moneyChange(slide.liquidNetWorthChange, currency, versus),
        }),
      ]),
    ];
  }

  // Under the slide's name: "TO DATE · 18 Dec" for the month or year in progress, else its
  // days, "1 – 30 Nov" or "1 Jan – 31 Dec" (the name says the year).
  function slideDates(slide, isYear) {
    const endDay = MaxFormat.shortDate(slide.endDate);
    if (slide.isRunning) return translate('To Date · {day}', { day: endDay });
    return isYear ? MaxFormat.shortDate(slide.endDate.substring(0, 4) + '-01-01') + ' – ' + endDay : translate('1 – {day}', { day: endDay });
  }

  // "vs Nov", "vs 2025": the period a change compares with.
  function versusOf(period) {
    return translate('vs {period}', { period });
  }

  function monthSlide(month, currency) {
    return {
      key: month.month,
      label: capitalized(MaxFormat.monthOfYear(month.month)),
      dates: slideDates(month),
      figures: month,
      content: slideContent(month, currency, { returns: [[translate('Return'), month.performance.percent]], wealthEnd: translate('End of Month'), versus: versusOf(MaxFormat.shortMonthName(monthNumberOf(month.startDay))) }),
    };
  }

  // The year in progress compares its income, expenses and surplus rate with the same months of
  // the year before: "VS JAN–NOV 2025"; a whole year: "VS 2025".
  function yearSlide(year, currency) {
    const against = year.cashFlowChange;
    const changes = {};
    if (against) {
      const [firstName, lastName] = [against.firstMonth, against.monthCount].map(MaxFormat.shortMonthName);
      const isWholeYear = against.firstMonth === 1 && against.monthCount === 12;
      const months = isWholeYear ? '' : (firstName === lastName ? firstName : firstName + '–' + lastName) + ' ';
      const versus = versusOf(months + against.year);
      changes.income = moneyChange(against.income, currency, versus);
      changes.expenses = moneyChange(against.expenses, currency, versus, true);
      if (against.surplusRatePoints != null) {
        changes.surplusRate = { label: versus, text: MaxFormat.signedPoints(against.surplusRatePoints), value: against.surplusRatePoints, smallest: 0.05 };
      }
    }
    return {
      key: String(year.year),
      label: String(year.year),
      dates: slideDates(year, true),
      figures: year,
      content: slideContent(year, currency, {
        changes,
        returns: [
          [translate('Market Return (TWR)'), year.performance.timeWeightedReturn],
          [translate('Your Return (MWR)'), year.performance.moneyWeightedReturn],
        ],
        wealthEnd: translate('End of Year'),
        versus: versusOf(year.year - 1),
      }),
    };
  }

  // The monthly and yearly cards: each its slides, the figures of each slide by key, its note
  // when there is nothing to show and its rates status.
  function performanceCard(name) {
    const card = {
      root: document.getElementById(name + '-slides'),
      empty: document.getElementById(name + '-empty'),
      statusId: name + '-rates',
      figuresByKey: new Map(),
    };
    card.slides = createSlides(card.root, () => showSlideRates(card));
    return card;
  }

  const monthCard = performanceCard('month');
  const yearCard = performanceCard('year');

  // Every slide values its days with their own rates. Those of all the slides load at once (each
  // day once), not when a slide shows, so another month or year shows its final figures right away.
  function renderPerformanceCard(card, slides, today) {
    slides.forEach((slide) => slide.figures.ratesDays.forEach((day) => loadPastRatesOf(day, today)));
    card.figuresByKey = new Map(slides.map((slide) => [slide.key, slide.figures]));
    card.root.hidden = slides.length === 0;
    card.empty.hidden = slides.length > 0;
    if (slides.length) card.slides.render(slides.map((slide) => ({ ...slide, isLoading: hasLoadingDays(slide.figures.missingDays) })));
    else showFailedRates(card.statusId, [], null);
  }

  function renderPerformanceCards(currency, today) {
    const monthly = MaxValuation.buildMonthlyPerformance(data, rates, pastRatesByDay, today);
    renderPerformanceCard(monthCard, monthly.months.map((month) => monthSlide(month, currency)), today);
    const yearly = MaxValuation.buildYearlyPerformance(data, rates, pastRatesByDay, today);
    renderPerformanceCard(yearCard, yearly.years.map((year) => yearSlide(year, currency)), today);
  }

  // Says so when the rates of the slide shown could not be loaded and today's stand in.
  function showSlideRates(card) {
    const figures = card.figuresByKey.get(card.slides.shownKey());
    if (!figures) return;
    const today = localToday();
    showFailedRates(card.statusId, figures.missingDays, (days) => {
      const [first, second] = days.map((day) => dayLabel(day, today));
      return second
        ? translate('The rates of {first} and {second} could not be loaded: today’s stand in.', { first, second })
        : translate('The rates of {day} could not be loaded: today’s stand in.', { day: first });
    });
  }

  // ----- Surplus and saved trend, and forecast: line charts of one column per month -----

  // "NOV 2026" for '2026-11'; shortMonthOfYear() is the same in a sentence.
  const monthLabel = (month) => capitalized(shortMonthOfYear(month));

  // Where the column `index` of `count` sits across the chart; a single one sits in the middle.
  function columnX(index, count, frame) {
    const innerWidth = frame.width - frame.left - frame.right;
    return frame.left + (count > 1 ? index / (count - 1) : 0.5) * innerWidth;
  }

  // Where a value sits up the chart: `lowest` at the bottom, `highest` at the top; values that
  // differ by less than half a unit are drawn across the middle.
  function valueScale(lowest, highest, frame) {
    const range = highest - lowest;
    const innerHeight = frame.height - frame.top - frame.bottom;
    return (value) => frame.top + (range >= 0.5 ? 1 - (value - lowest) / range : 0.5) * innerHeight;
  }

  // Round amounts for the lines across the chart, from the one below `lowest` to the one above
  // `highest`, in steps of 1, 2, 2.5 or 5 times a power of ten.
  function axisAmounts(lowest, highest) {
    const range = highest - lowest >= 0.5 ? highest - lowest : Math.max(1, Math.abs(highest) * 0.1);
    const roughStep = Math.max(1, range / AXIS_LINES);
    const power = Math.pow(10, Math.floor(Math.log10(roughStep)));
    const step = [1, 2, 2.5, 5, 10].map((factor) => factor * power).find((candidate) => candidate >= roughStep * 0.999);
    const first = Math.floor(lowest / step);
    const last = Math.max(first + 1, Math.ceil(highest / step));
    return Array.from({ length: last - first + 1 }, (_, index) => (first + index) * step);
  }

  // "2.5K", "232.5K", "1.25M": an amount beside the chart, without its currency (written in capitals).
  const axisAmount = (amount) => number(amount, { notation: 'compact', maximumFractionDigits: 4 }).toUpperCase();
  // The same, rounded, for an amount that is not a round one.
  const endAmount = (amount) => number(amount, { notation: 'compact', maximumSignificantDigits: 4 }).toUpperCase();

  // The lines across the chart with their amounts (the one at zero brighter), and the months
  // below: each, or every 2nd, 3rd, 6th or 12th, with the year under the first and each January.
  function drawAxes(svg, amounts, months, x, y, frame) {
    amounts.forEach((amount) => {
      const label = svgElement('text', { class: 'chart-axis-label', x: frame.left - 12, y: y(amount) + 4, 'text-anchor': 'end' });
      label.textContent = axisAmount(amount);
      svg.append(svgElement('line', { class: 'chart-grid' + (amount === 0 ? ' chart-grid-zero' : ''), x1: frame.left, x2: frame.width - frame.right, y1: y(amount), y2: y(amount) }), label);
    });
    const step = [1, 2, 3, 6, 12].find((candidate) => months.length / candidate <= AXIS_MONTHS) || 12;
    const named = months.map((month, index) => ({ month, index })).filter(({ month }) => (Number(month.substring(5, 7)) - 1) % step === 0);
    named.forEach(({ month, index }, position) => {
      const name = svgElement('text', { class: 'chart-axis-label', x: x(index), y: frame.height - frame.bottom + 22, 'text-anchor': 'middle' });
      name.textContent = shortMonthTitle(monthNumberOf(month));
      svg.append(name);
      if (position > 0 && named[position - 1].month.substring(0, 4) === month.substring(0, 4)) return;
      const year = svgElement('text', { class: 'chart-axis-label chart-axis-year', x: x(index), y: frame.height - frame.bottom + 38, 'text-anchor': 'middle' });
      year.textContent = month.substring(0, 4);
      svg.append(year);
    });
  }

  // A path through `points` ({ x, y }), in order.
  function linePath(points) {
    return points.map((point, index) => (index ? 'L' : 'M') + point.x.toFixed(2) + ' ' + point.y.toFixed(2)).join(' ');
  }

  // A line chart of one column per month ('YYYY-MM'), drawn in `frame` (PHONE_CHART or one of the
  // computer's, with axes). series: [{ name, values }], values[index]: the value of a column,
  // null where the series has none (its line goes on to the next value). The chart is
  // drawn in a box that takes the pointer and the arrow keys (once it has focus): pointing at
  // a column or moving to it calls onPoint(index, isPreview), isPreview for a mouse that only
  // passes over it; the caller then calls mark(index) to show it, or mark(null) to show none.
  // onLeave(): the pointer or a finger went away (or the focus did). Before the lines:
  // decorate(svg, x, y).
  function lineChart({ months, frame, series, label, extraValues = [], decorate, onPoint, onLeave }) {
    const count = months.length;
    const values = [...extraValues, ...series.flatMap((line) => line.values.filter((value) => value != null))];
    if (!values.length) values.push(0);
    const amounts = frame.hasAxes ? axisAmounts(Math.min(...values), Math.max(...values)) : values;
    const y = valueScale(Math.min(...amounts), Math.max(...amounts), frame);
    const x = (index) => columnX(index, count, frame);
    // Lines up and down the chart: from edge to edge, or down to the months.
    const topY = frame.hasAxes ? frame.top : 0;
    const bottomY = frame.hasAxes ? frame.height - frame.bottom : frame.height;

    const box = element('div', 'line-chart');
    box.tabIndex = 0;
    box.setAttribute('role', 'img');
    box.setAttribute('aria-label', label);
    const svg = svgElement('svg', { class: 'sparkline', viewBox: '0 0 ' + frame.width + ' ' + frame.height, 'aria-hidden': 'true', focusable: 'false' });
    if (frame.hasAxes) drawAxes(svg, amounts, months, x, y, frame);
    if (decorate) decorate(svg, x, y, topY, bottomY);
    series.forEach((line) => {
      const points = line.values.map((value, index) => (value == null ? null : { x: x(index), y: y(value) })).filter(Boolean);
      if (points.length) svg.append(svgElement('path', { class: 'chart-line series-' + line.name, d: linePath(points) }));
      if (line.dots) points.forEach((point) => svg.append(svgElement('circle', { class: 'chart-dot series-' + line.name, cx: point.x, cy: point.y, r: frame.dotRadius })));
    });
    const hairline = svgElement('line', { class: 'sparkline-hairline', y1: topY, y2: bottomY, visibility: 'hidden' });
    const markers = series.map((line) => svgElement('circle', { class: 'sparkline-dot series-' + line.name, r: frame.markerRadius, visibility: 'hidden' }));
    svg.append(hairline, ...markers);
    box.append(svg);

    let markedIndex = null;
    function mark(index) {
      markedIndex = index;
      hairline.setAttribute('visibility', index == null ? 'hidden' : 'visible');
      if (index != null) {
        hairline.setAttribute('x1', x(index));
        hairline.setAttribute('x2', x(index));
      }
      series.forEach((line, lineIndex) => {
        const value = index == null ? null : line.values[index];
        markers[lineIndex].setAttribute('visibility', value == null ? 'hidden' : 'visible');
        if (value != null) {
          markers[lineIndex].setAttribute('cx', x(index));
          markers[lineIndex].setAttribute('cy', y(value));
        }
      });
    }

    function columnAt(clientX) {
      const bounds = svg.getBoundingClientRect();
      const pointerX = ((clientX - bounds.left) / bounds.width) * frame.width;
      let nearest = 0;
      for (let index = 1; index < count; index++) {
        if (Math.abs(x(index) - pointerX) < Math.abs(x(nearest) - pointerX)) nearest = index;
      }
      return nearest;
    }

    box.addEventListener('pointerdown', (event) => onPoint(columnAt(event.clientX), false));
    box.addEventListener('pointermove', (event) => onPoint(columnAt(event.clientX), event.pointerType === 'mouse' && !event.buttons));
    box.addEventListener('pointerleave', () => onLeave && onLeave());
    box.addEventListener('pointercancel', () => onLeave && onLeave());
    box.addEventListener('pointerup', (event) => {
      if (event.pointerType !== 'mouse' && onLeave) onLeave();
    });
    box.addEventListener('keydown', (event) => {
      const lastIndex = count - 1;
      const current = markedIndex == null ? lastIndex : markedIndex;
      const moves = { ArrowLeft: current - 1, ArrowRight: current + 1, Home: 0, End: lastIndex };
      if (!(event.key in moves)) return;
      event.preventDefault();
      onPoint(Math.min(lastIndex, Math.max(0, moves[event.key])), false);
    });
    box.addEventListener('blur', () => onLeave && onLeave());
    return { box, mark };
  }

  // The space between the line of `values` and zero, faintly filled.
  function areaToZero(name, values, x, y) {
    const points = values.map((value, index) => (value == null ? null : { x: x(index), y: y(value) })).filter(Boolean);
    if (points.length < 2) return [];
    const edge = [{ x: points[points.length - 1].x, y: y(0) }, { x: points[0].x, y: y(0) }];
    return [svgElement('path', { class: 'chart-area series-' + name, d: linePath([...points, ...edge]) + ' Z' })];
  }

  // An amount in a chart's values or statistics: whole, red below zero; '—' without one.
  function showAmount(target, value, currency) {
    target.textContent = value == null ? '—' : money(value, currency, withoutCents);
    target.classList.toggle('amount-out', value != null && value <= -smallestShown(false));
  }

  // The trend: a line for the surplus and one for what was saved, a dot on each month (up to
  // TREND_DOTS_UP_TO months), a line at zero and a red one on each month left out. The month
  // picked stays marked; tapping, clicking or sliding along the chart picks another, and a mouse
  // that passes over a month shows its figures until it leaves the chart.
  function renderTrend(currency, today) {
    const trend = MaxValuation.buildSurplusTrend(data, rates, today);
    const months = MaxValuation.trendRange(trend.months, trendRange);
    document.querySelectorAll('[data-trend-range]').forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.trendRange === trendRange)));
    document.getElementById('trend-content').hidden = months.length === 0;
    document.getElementById('trend-empty').hidden = months.length > 0;
    if (!months.length) return;

    const counted = months.filter((item) => !trendLeftOut.has(item.month));
    const valuesOf = (key) => months.map((item) => (trendLeftOut.has(item.month) ? null : item[key]));
    const withDots = months.length <= TREND_DOTS_UP_TO;
    const frame = COMPUTER_LAYOUT.matches ? COMPUTER_CHART : PHONE_CHART;
    const chart = lineChart({
      months: months.map((item) => item.month),
      frame,
      series: [
        { name: 'saved', values: valuesOf('saved'), dots: withDots },
        { name: 'surplus', values: valuesOf('surplus'), dots: withDots },
      ],
      extraValues: [0],
      label: translate('Surplus and saved, {first} to {last}', { first: shortMonthOfYear(months[0].month), last: shortMonthOfYear(months[months.length - 1].month) }),
      decorate: (svg, x, y, topY, bottomY) => {
        if (frame.hasAxes) svg.append(...areaToZero('surplus', valuesOf('surplus'), x, y));
        else svg.append(svgElement('line', { class: 'sparkline-start', x1: frame.left, x2: frame.width - frame.right, y1: y(0), y2: y(0) }));
        months.forEach((item, index) => {
          if (trendLeftOut.has(item.month)) svg.append(svgElement('line', { class: 'chart-left-out', x1: x(index), x2: x(index), y1: topY, y2: bottomY }));
        });
      },
      onPoint: (index, isPreview) => {
        if (!isPreview) trendMonth = months[index].month;
        showTrendMonth(index);
      },
      onLeave: () => showTrendMonth(pickedIndex()),
    });
    document.getElementById('trend-chart').replaceChildren(chart.box);

    // The month picked, or the latest when it is not in the range.
    function pickedIndex() {
      const index = months.findIndex((item) => item.month === trendMonth);
      return index >= 0 ? index : months.length - 1;
    }

    function showTrendMonth(index) {
      const item = months[index];
      const isLeftOut = trendLeftOut.has(item.month);
      chart.mark(index);
      setText('trend-month-name', isLeftOut ? translate('{month} · left out', { month: monthLabel(item.month) }) : monthLabel(item.month));
      document.getElementById('trend-month-values').classList.toggle('chart-values-left-out', isLeftOut);
      showAmount(document.getElementById('trend-month-surplus'), item.surplus, currency);
      showAmount(document.getElementById('trend-month-saved'), item.saved, currency);
      const toggle = document.getElementById('trend-toggle');
      toggle.textContent = isLeftOut ? translate('Count In') : translate('Leave Out');
      toggle.setAttribute('aria-label', isLeftOut ? translate('Count {month} in the trend', { month: shortMonthOfYear(item.month) }) : translate('Leave {month} out of the trend', { month: shortMonthOfYear(item.month) }));
    }
    trendMonth = months[pickedIndex()].month;
    showTrendMonth(pickedIndex());

    const first = monthLabel(months[0].month);
    const last = monthLabel(months[months.length - 1].month);
    const leftOut = months.length - counted.length;
    setText(
      'trend-dates',
      [first === last ? first : first + ' – ' + last, translateCount(months.length, '1 month', '{count} months'), leftOut && translate('{count} left out', { count: leftOut })].filter(Boolean).join(' · '),
    );

    const statistics = MaxValuation.trendStatistics(counted);
    [
      ['min', 'min'],
      ['average', 'average'],
      ['max', 'max'],
    ].forEach(([idPart, key]) => {
      showAmount(document.getElementById('trend-' + idPart + '-surplus'), statistics ? statistics.surplus[key] : null, currency);
      showAmount(document.getElementById('trend-' + idPart + '-saved'), statistics ? statistics.saved[key] : null, currency);
    });
  }

  // The forecast: liquid net worth, or net worth, at the end of each month so far and today, then the three
  // projections from today on over a faint band between the lowest and the highest, a dashed
  // line on today. On a computer the amount each projection ends on is beside its end. Pointing
  // at a month shows its values, and the surplus expected in it; without a pointer, those of
  // the last month. MAX is offered once there are more than 12 past months to tell from.
  function renderForecast(currency, today) {
    const forecast = MaxValuation.buildForecast(data, rates, pastRatesByDay, today, forecastScope, forecastRange);
    document.querySelectorAll('[data-forecast-scope]').forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.forecastScope === forecastScope)));
    document.querySelectorAll('[data-forecast-range]').forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.forecastRange === forecast.range)));
    const maxButton = document.querySelector('[data-forecast-range="max"]');
    maxButton.hidden = forecast.maxMonths <= 12;
    maxButton.setAttribute('aria-label', translate('Next {count} months', { count: forecast.maxMonths }));
    forecast.ratesDays.forEach((day) => loadPastRatesOf(day, today));
    showForecastRates(forecast);
    document.getElementById('forecast-content').hidden = !forecast.hasForecast;
    document.getElementById('forecast-empty').hidden = forecast.hasForecast;
    setText(
      'forecast-empty',
      forecast.forecastFrom ? translate('A forecast needs 3 months of your figures. It starts in {month}.', { month: MaxFormat.monthOfYear(forecast.forecastFrom) }) : translate('Not enough history to forecast.'),
    );
    if (!forecast.hasForecast) return;

    const todayIndex = forecast.history.length - 1;
    const columns = [
      ...forecast.history.map((point, index) => ({ month: point.month, history: point.value, ...(index === todayIndex ? { pessimistic: point.value, neutral: point.value, optimistic: point.value } : {}) })),
      ...forecast.projections.map((item) => (forecast.hasSurplus ? item : { ...item, surplus: null })),
    ];
    const valuesOf = (key) => columns.map((column) => (column[key] == null ? null : column[key]));
    const projected = forecast.projections[forecast.projections.length - 1];
    const frame = COMPUTER_LAYOUT.matches ? COMPUTER_FORECAST_CHART : PHONE_CHART;
    const chart = lineChart({
      months: columns.map((column) => column.month),
      frame,
      series: ['history', 'pessimistic', 'optimistic', 'neutral'].map((name) => ({ name, values: valuesOf(name) })),
      label: forecastLabel(forecast, projected.month, currency),
      decorate: (svg, x, y, topY, bottomY) => {
        const upper = columns.map((column, index) => (column.optimistic == null ? null : { x: x(index), y: y(column.optimistic) })).filter(Boolean);
        const lower = columns.map((column, index) => (column.pessimistic == null ? null : { x: x(index), y: y(column.pessimistic) })).filter(Boolean);
        svg.append(
          svgElement('path', { class: 'forecast-band', d: linePath([...upper, ...lower.reverse()]) + ' Z' }),
          svgElement('line', { class: 'sparkline-start', x1: x(todayIndex), x2: x(todayIndex), y1: topY, y2: bottomY }),
        );
        if (!frame.hasAxes) return;
        const todayLabel = svgElement('text', { class: 'chart-axis-label', x: x(todayIndex), y: topY - 8, 'text-anchor': 'middle' });
        todayLabel.textContent = translate('Today');
        svg.append(todayLabel);
        const areApart = y(projected.pessimistic) - y(projected.neutral) >= END_LABEL_GAP && y(projected.neutral) - y(projected.optimistic) >= END_LABEL_GAP;
        (areApart ? ['pessimistic', 'optimistic', 'neutral'] : ['neutral']).forEach((name) => {
          const endX = x(columns.length - 1);
          const endLabel = svgElement('text', { class: 'chart-end-label', x: endX + 10, y: y(projected[name]) + 4 });
          endLabel.textContent = endAmount(projected[name]);
          svg.append(svgElement('circle', { class: 'chart-dot series-' + name, cx: endX, cy: y(projected[name]), r: frame.dotRadius }), endLabel);
        });
      },
      onPoint: (index) => showForecastPoint(index),
      onLeave: () => showForecastPoint(null),
    });
    document.getElementById('forecast-chart').replaceChildren(chart.box);

    function showForecastPoint(index) {
      const column = columns[index == null ? columns.length - 1 : index];
      chart.mark(index);
      const month = monthLabel(column.month);
      setText('forecast-point-name', index === todayIndex ? translate('Today') : index == null ? translate('{month} · in {count} months', { month, count: forecast.monthCount }) : month);
      ['history', 'neutral', 'pessimistic', 'optimistic', 'surplus'].forEach((key) => showAmount(document.getElementById('forecast-point-' + key), column[key], currency));
    }
    showForecastPoint(null);

    setText('forecast-dates', monthLabel(columns[0].month) + ' – ' + monthLabel(projected.month));
    renderForecastFigures(forecast, projected.month, currency);
    renderForecastNote(forecast);
  }

  function forecastLabel(forecast, lastMonth, currency) {
    const values = { today: money(forecast.currentValue, currency, withoutCents), projected: money(forecast.projectedValue, currency, withoutCents), month: shortMonthOfYear(lastMonth) };
    return forecastScope === 'netWorth'
      ? translate('Net worth {today} today, {projected} projected for {month}', values)
      : translate('Liquid net worth {today} today, {projected} projected for {month}', values);
  }

  // From today's value to the projected one: the surplus expected, the part of it saved, and
  // what the investments gain and, when they count, how property and pensions change.
  function renderForecastFigures(forecast, lastMonth, currency) {
    const { totals, hasSurplus } = forecast;
    const showSigned = (id, amount) => {
      const target = document.getElementById(id);
      target.textContent = amount == null ? '—' : signedMoney(amount, currency, withoutCents);
      colorBySign(target, amount || 0, smallestShown(false));
    };
    showAmount(document.getElementById('forecast-current'), forecast.currentValue, currency);
    showSigned('forecast-surplus', hasSurplus ? totals.surplus : null);
    setText(
      'forecast-cash-flow',
      hasSurplus ? translate('In {income} · out {expenses}', { income: money(totals.income, currency, withoutCents), expenses: money(totals.expenses, currency, withoutCents) }) : translate('Needs recent incomes and expenses'),
    );
    showSigned('forecast-saved', hasSurplus ? totals.saved : null);
    setText('forecast-saved-share', hasSurplus && totals.surplus > 0 ? translate('{percent} of it', { percent: percent(forecast.savedShare * 100) }) : '');
    showSigned('forecast-gain', totals.gain);
    setText('forecast-return', forecast.returns.length ? translate('{percent} a month', { percent: signedPercent(forecast.meanReturn) + ' ± ' + percent(forecast.spread) }) : translate('No returns yet'));
    const others = [forecast.hasProperty && translate('Property'), forecast.hasPensions && translate('Pensions')].filter(Boolean);
    document.getElementById('forecast-other-figure').hidden = others.length === 0;
    setText('forecast-other-name', others.join(', '));
    showSigned('forecast-other', totals.property + totals.pensions);
    setText('forecast-projected-name', monthLabel(lastMonth));
    showAmount(document.getElementById('forecast-projected'), forecast.projectedValue, currency);
    const growth = document.getElementById('forecast-growth');
    growth.textContent = signedMoney(forecast.growth.amount, currency, withoutCents) + ' (' + signedPercent(forecast.growth.percent) + ')';
    colorBySign(growth, forecast.growth.amount, smallestShown(false));
  }

  // Says so when a year without planned expenses takes those of the year before; nothing otherwise.
  function renderForecastNote(forecast) {
    const note = document.getElementById('forecast-note');
    const planYear = forecast.assumedPlanYear;
    const years = forecast.yearsWithoutPlan;
    note.hidden = !planYear;
    if (!planYear) note.textContent = '';
    else note.textContent = years.length > 1 ? translate('No expenses are planned from {year} on: those of {planYear} stand in.', { year: years[0], planYear }) : translate('No expenses are planned for {year} yet: those of {planYear} stand in.', { year: years[0], planYear });
  }

  // The forecast values the month ends with their own rates; today's stand in for those that
  // still load or could not be loaded.
  function showForecastRates(forecast) {
    const missingDays = forecast.hasForecast ? forecast.missingDays : [];
    showRatesLoading(document.getElementById('forecast-content'), hasLoadingDays(missingDays));
    showFailedRates('forecast-rates', missingDays, () => translate('The rates of some past month ends could not be loaded: today’s stand in.'));
  }

  // ==================== Loading ====================

  // Loads the rates of past days before they are asked for, when the figures need them: the day
  // before each period to pick from (the period card's, the investments card's and the
  // portfolios'), and the month ends of the longest forecast, which uses those of all the others.
  function loadPickableRates() {
    const today = localToday();
    // A metal account, all the investments card needs rates for, needs them in the period card too.
    if (MaxValuation.buildPeriod(data, period, rates, null, today).needsStartRates) {
      MaxValuation.PERIODS.forEach((item) => loadPastRatesOf(MaxValuation.periodStartDay(item, today), today));
    }
    MaxValuation.buildForecast(data, rates, pastRatesByDay, today, 'netWorth', 'max').ratesDays.forEach((day) => loadPastRatesOf(day, today));
  }

  // Rates of many past days arrive close together: the page is drawn once for those of a moment.
  let renderTimer = null;
  function renderSoon() {
    if (renderTimer != null) return;
    renderTimer = setTimeout(() => {
      renderTimer = null;
      render();
    }, RENDER_DELAY_MILLISECONDS);
  }

  async function loadPastRatesOf(day, today) {
    const symbols = MaxMarket.symbolsOf(data);
    const symbolsText = symbols.join(' ');
    // The first account or asset in a new currency or metal: the rates loaded do not have it.
    if (symbolsText !== pastRatesSymbols) {
      pastRatesSymbols = symbolsText;
      pastRatesByDay.clear();
      pastRatesLoading.clear();
    }
    if (pastRatesByDay.has(day) || pastRatesLoading.has(day)) return;
    pastRatesLoading.add(day);
    const loaded = await MaxMarket.loadOn(day, today, symbols);
    // Asked again meanwhile, with other symbols.
    if (symbolsText !== pastRatesSymbols) return;
    pastRatesLoading.delete(day);
    pastRatesByDay.set(day, loaded);
    renderSoon();
  }

  async function loadRates() {
    ratesState = 'loading';
    render();
    rates = (await MaxMarket.load(localToday())) || rates;
    ratesState = rates ? 'ready' : 'failed';
    render();
  }

  async function start() {
    if (loading) return;
    if (!ApiClient.hasSession()) return goToSignIn();

    loading = true;
    // Rates of a past day that could not be loaded are asked again.
    pastRatesByDay.forEach((loaded, day) => {
      if (!loaded) pastRatesByDay.delete(day);
    });
    priceHistory.askAgain();
    if (!data) showView('loading');
    try {
      data = await ApiClient.loadData(COLLECTIONS);

      const saved = MaxMarket.savedRates();
      if (saved) rates = saved.rates;
      showRefreshError(null);
      render();
      showView('content');
      loadPickableRates();
      // Rates are asked only when something is in another currency or is metal.
      if (MaxValuation.buildDashboard(data, rates, localToday()).needsRates && !(saved && saved.isFresh)) await loadRates();
    } catch (error) {
      if (error.status === 401) return goToSignIn();
      // A refresh that failed keeps what is on screen and says why.
      if (data) showRefreshError(error);
      else showLoadError(error);
    } finally {
      loading = false;
    }
  }

  // ==================== Events ====================

  document.getElementById('dashboard-retry').addEventListener('click', start);

  // The installed app has no browser pull to refresh: pulling the page down fetches the data again.
  MaxPullRefresh.enable({ refresh: start, isBusy: () => loading || quickUpdate.isBusy() });

  document.querySelectorAll('[data-period]').forEach((button) => {
    button.addEventListener('click', () => {
      if (!data || button.dataset.period === period) return;
      period = button.dataset.period;
      render();
      loadPickableRates();
    });
  });

  document.querySelectorAll('[data-wealth-period]').forEach((button) => {
    button.addEventListener('click', () => {
      if (!data || button.dataset.wealthPeriod === wealthPeriod) return;
      wealthPeriod = button.dataset.wealthPeriod;
      const today = localToday();
      renderWealth(MaxValuation.buildDashboard(data, rates, today), today);
    });
  });

  document.querySelectorAll('[data-trend-range]').forEach((button) => {
    button.addEventListener('click', () => {
      if (!data || button.dataset.trendRange === trendRange) return;
      trendRange = button.dataset.trendRange;
      renderTrend(data.user.mainCurrency, localToday());
    });
  });

  document.querySelectorAll('[data-forecast-scope]').forEach((button) => {
    button.addEventListener('click', () => {
      if (!data || button.dataset.forecastScope === forecastScope) return;
      forecastScope = button.dataset.forecastScope;
      renderForecast(data.user.mainCurrency, localToday());
    });
  });

  document.querySelectorAll('[data-forecast-range]').forEach((button) => {
    button.addEventListener('click', () => {
      if (!data || button.dataset.forecastRange === forecastRange) return;
      forecastRange = button.dataset.forecastRange;
      renderForecast(data.user.mainCurrency, localToday());
    });
  });

  // The charts of the trend and the forecast are drawn for a phone or for a computer.
  COMPUTER_LAYOUT.addEventListener('change', () => {
    if (data) render();
  });

  // Numbers written another way, other cards …
  MaxPreferences.onChange(() => {
    if (data) render();
  });

  // LEAVE OUT / COUNT IN: the month picked leaves the trend's lines and statistics, or comes back.
  document.getElementById('trend-toggle').addEventListener('click', () => {
    if (!data || !trendMonth) return;
    if (trendLeftOut.has(trendMonth)) trendLeftOut.delete(trendMonth);
    else trendLeftOut.add(trendMonth);
    renderTrend(data.user.mainCurrency, localToday());
  });

  document.querySelectorAll('[data-investments-period]').forEach((button) => {
    button.addEventListener('click', () => {
      if (!data || button.dataset.investmentsPeriod === investmentsPeriod) return;
      investmentsPeriod = button.dataset.investmentsPeriod;
      render();
      loadPickableRates();
    });
  });

  start();
})();
