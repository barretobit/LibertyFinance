/* ===== Max dashboard (max/dashboard.html) =====
 *
 * One profile's wealth today and over a period: net worth, liquid net worth, the cash
 * flow and investment performance of the period picked (YTD, 3M, 6M, 1Y), one line per
 * portfolio with its value and a small chart of it since the start of the year, the
 * performance of each investment account over a period picked in its own card, a card of the
 * last months and one of the last years, a slide each (EARNING PERFORMANCE, YEARLY
 * PERFORMANCE), and buttons to the other places of Max (plain markup in dashboard.html,
 * nothing here). The numbers
 * come from MaxValuation (js/valuation.js); the exchange rates and metal prices from
 * MaxMarket (js/market.js); money and dates are written by MaxFormat (js/format.js).
 *
 * The profile: ?profile=<id> in the address, else the current profile; opening it makes
 * it the current one. No session: the sign in page. Not one of the user's profiles: home.
 * The page shows the API data at once; when it needs rates and has no recent copy, it
 * shows the amounts 1:1 meanwhile and draws everything again once Randata answers. The
 * period's investment performance also asks for the rates of the day before the period,
 * when an investment is in another currency or is metal; today's stand in meanwhile. So does
 * the investments card for its own period, when an account is metal, and the slide shown in
 * the monthly and yearly cards for the end of its month or year and of the one before.
 * Text that comes from the user or the server is written with textContent only.
 *
 * No buttons in the header, only the profile's name. Refresh: pull the page down
 * (js/pull-refresh.js in the installed app; a browser tab has its own, which loads the page
 * again). Other profiles: CHANGE PROFILE at the bottom of the page, a link to home.html.
 */

(() => {
  const SIGN_IN_PAGE = './';
  const HOME_PAGE = 'home.html';
  const COLLECTIONS = ['portfolios', 'accounts', 'transactions', 'assets', 'asset-history', 'incomes', 'expenses'];
  const DATA_KEYS = { 'asset-history': 'assetHistory' };
  // The portfolio charts always cover the year so far, whatever period the period card shows.
  const PORTFOLIO_PERIOD = 'ytd';
  // Portfolio chart drawing area, in SVG units; CSS sets its size on screen (same proportions).
  const SPARKLINE_WIDTH = 96;
  const SPARKLINE_HEIGHT = 32;
  const SPARKLINE_PADDING = 3;
  const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';
  const DAY_MILLISECONDS = 86400000;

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
  let period = MaxValuation.PERIODS[0];
  let investmentsPeriod = MaxValuation.PERIODS[0];
  // Rates of past days, per day ('YYYY-MM-DD'): the day before a period, and the month- and
  // year-ends of the monthly and yearly cards. The rates, or null when they could not be loaded
  // (asked again on the next refresh).
  const pastRatesByDay = new Map();
  const pastRatesLoading = new Set();
  // The portfolio histories last computed, and what they were computed from: they are
  // computed again only when the data, the rates or the day change.
  let portfolioHistories = { data: null, rates: null, today: null, histories: null };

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

  // ==================== Formatting ====================

  const { localToday, smallestShown, money, signedMoney, percent, signedPercent, dayLabel, rangeLabel } = MaxFormat;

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
    message.textContent = error ? 'Could not refresh: ' + error.message : '';
    message.hidden = !error;
  }

  // ==================== Rendering ====================

  function render() {
    const today = localToday();
    const dashboard = MaxValuation.buildDashboard(data, rates, today);
    const currency = dashboard.mainCurrency;

    setText('profile-name', data.profile.name);
    document.title = data.profile.name + ' · Liberty Finance';

    // ----- Wealth -----
    // Net worth and the period: whole amounts, no cents.
    const withoutCents = { cents: false };
    setText('net-worth', money(dashboard.netWorth, currency, withoutCents));
    setText('liquid-net-worth', money(dashboard.liquidNetWorth, currency, withoutCents));
    renderRatesStatus(dashboard);

    renderPeriod(currency, today);
    renderPortfolios(dashboard, today);
    renderInvestments(today);
    renderPerformanceCards(currency, today);
  }

  // Speaks up only when the amounts are not right yet or cannot be: rates still loading or
  // not loaded (other currencies count 1:1), a currency without a rate, a metal without a
  // price. With all the rates it needs, the page says nothing about them.
  function renderRatesStatus(dashboard) {
    const status = document.getElementById('rates-status');
    const messages = [];
    if (dashboard.needsRates) {
      if (ratesState === 'loading' && !rates) messages.push('Loading exchange rates… Other currencies count 1:1 until then.');
      else if (!rates) messages.push('Exchange rates could not be loaded: other currencies count 1:1.');
      else {
        if (dashboard.missingRates.length) messages.push('No rate for ' + dashboard.missingRates.join(', ') + ': counted 1:1.');
        if (dashboard.missingMetalPrice) messages.push('No metal price: metals use their last trade price.');
      }
    }
    status.textContent = messages.join(' ');
    status.hidden = messages.length === 0;
    status.classList.toggle('dashboard-rates-warning', Boolean(dashboard.needsRates && (!rates || dashboard.missingRates.length || dashboard.missingMetalPrice)));
  }

  function renderPeriod(currency, today) {
    const startDay = MaxValuation.periodStartDay(period, today);
    const startRates = pastRatesByDay.get(startDay) || null;
    const result = MaxValuation.buildPeriod(data, period, rates, startRates, today);

    document.querySelectorAll('[data-period]').forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.period === period)));
    setText('period-dates', rangeLabel(result.startDate, result.endDate));
    const withoutCents = { cents: false };
    setText('period-income', money(result.income, currency, withoutCents));
    setText('period-expenses', money(result.expenses, currency, withoutCents));
    setText('period-saved', money(result.saved, currency, withoutCents));
    setText('period-savings-rate', result.savingsRate == null ? '—' : percent(result.savingsRate));

    // "+CHF 1,234.56 (+2.9%)"; no account included in performance: nothing to show. A loss shows in red.
    const performance = result.performance;
    const hasPerformance = performance.accountCount > 0;
    const performanceValue = document.getElementById('period-performance');
    performanceValue.textContent = hasPerformance
      ? signedMoney(performance.gain, currency, withoutCents) + (performance.percent != null ? ' (' + signedPercent(performance.percent) + ')' : '')
      : '—';
    performanceValue.classList.toggle('amount-out', hasPerformance && performance.gain <= -smallestShown(false));

    showStartRatesStatus(document.getElementById('period-rates'), result.startRatesMissing, startDay, today);
  }

  // The start value needs the rates of the day before the period; today's stand in until then.
  // Says so in `status` while they load, and in orange when they could not be loaded.
  function showStartRatesStatus(status, startRatesMissing, startDay, today) {
    let message = '';
    if (startRatesMissing) {
      message = pastRatesByDay.has(startDay)
        ? 'The rates of ' + dayLabel(startDay, today) + ' could not be loaded: today’s stand in for the start value.'
        : 'Loading the rates of ' + dayLabel(startDay, today) + '… Today’s stand in until then.';
    }
    status.textContent = message;
    status.hidden = !message;
    status.classList.toggle('dashboard-rates-warning', pastRatesByDay.has(startDay) && !pastRatesByDay.get(startDay));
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
    showStartRatesStatus(document.getElementById('investments-rates'), result.startRatesMissing, startDay, today);
  }

  // ----- Portfolios: one line each, with how its value went since the start of the year -----

  function historiesFor(today) {
    const cached = portfolioHistories;
    if (cached.data !== data || cached.rates !== rates || cached.today !== today) {
      portfolioHistories = { data, rates, today, histories: MaxValuation.buildPortfolioHistory(data, PORTFOLIO_PERIOD, rates, today) };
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

  // The small chart of one portfolio: its value line over a faint area, a dotted line at the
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
    chart.classList.add(history.change >= 0.5 ? 'trend-up' : history.change <= -0.5 ? 'trend-down' : 'trend-flat');
    chart.tabIndex = 0;
    chart.setAttribute('role', 'img');
    const currency = data.profile.mainCurrency;
    const withoutCents = { cents: false };
    chart.setAttribute(
      'aria-label',
      portfolio.name + ': ' + money(history.startValue, currency, withoutCents) + ' on ' + dayLabel(points[0].date, today) + ', ' + money(history.endValue, currency, withoutCents) + ' today',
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

  // "+3.2%", or "+CHF 1,200" when the start value was zero; red when it went down.
  function showChange(target, history, currency) {
    const withoutCents = { cents: false };
    target.textContent = history.percent != null ? signedPercent(history.percent) : signedMoney(history.change, currency, withoutCents);
    target.classList.toggle('amount-in', history.change >= 0.5);
    target.classList.toggle('amount-out', history.change <= -0.5);
  }

  function renderPortfolios(dashboard, today) {
    const currency = dashboard.mainCurrency;
    const withoutCents = { cents: false };
    const histories = historiesFor(today);
    document.getElementById('portfolio-list').replaceChildren(
      ...dashboard.portfolios.map((portfolio) => {
        const history = histories.get(portfolio.id);
        const row = element('li', 'portfolio-row');
        const figures = element('span', 'portfolio-figures');
        const value = element('span', 'portfolio-value', money(portfolio.value, currency, withoutCents));
        figures.append(value);
        row.append(element('h3', 'portfolio-name', portfolio.name));
        if (history) {
          const change = element('span', 'portfolio-change');
          showChange(change, history, currency);
          figures.append(change);
          // While a day is pointed at: its value and date in place of today's value and the change.
          const showPoint = (index) => {
            if (index == null) {
              value.textContent = money(portfolio.value, currency, withoutCents);
              showChange(change, history, currency);
              return;
            }
            const point = history.points[index];
            value.textContent = money(point.value, currency, withoutCents);
            change.textContent = dayLabel(point.date, today);
            change.classList.remove('amount-in', 'amount-out');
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

    const stepBehavior = () => (window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth');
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

    // newSlides: [{ key, label, dates, content: [nodes] }], the oldest first. The slide shown
    // stays shown while it is still there, else the latest shows. The same slides as before
    // are filled again in place, so the track does not move.
    function render(newSlides) {
      const shownKey = slides[shownIndex] ? slides[shownIndex].key : null;
      const sameSlides = newSlides.length === slides.length && newSlides.every((slide, index) => slide.key === slides[index].key);
      slides = newSlides;
      if (sameSlides) {
        newSlides.forEach((slide, index) => track.children[index].replaceChildren(...slide.content));
      } else {
        track.replaceChildren(
          ...newSlides.map((slide) => {
            const item = element('li', 'slide');
            item.setAttribute('aria-label', slide.label);
            item.append(...slide.content);
            return item;
          }),
        );
        dots.replaceChildren(...newSlides.map(() => element('span', 'slides-dot')));
      }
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
  function shortMonthName(date) {
    return MaxFormat.monthName(Number(date.substring(5, 7))).substring(0, 3);
  }

  // One line of a slide: its label and value. signed: { value, smallest }, the value in green
  // when up and red when down; negative: the same, red when below zero only. change: a line
  // under the value with its change against the period before ({ text, value, smallest,
  // lowerIsBetter }), green when better and red when worse.
  function slideFigure(label, text, { signed, negative, change } = {}) {
    const figure = element('div', 'dashboard-figure');
    const value = element('dd', null, text);
    if (signed) colorBySign(value, signed.value, signed.smallest);
    if (negative) value.classList.toggle('amount-out', negative.value <= -negative.smallest);
    figure.append(element('dt', null, label), value);
    if (change) {
      const changeLine = element('dd', 'figure-change', change.text);
      colorBySign(changeLine, change.lowerIsBetter ? -change.value : change.value, change.smallest);
      figure.append(changeLine);
    }
    return figure;
  }

  function slideSection(title, figures) {
    const section = element('section', 'slide-section');
    const list = element('dl', 'dashboard-figures slide-figures');
    list.append(...figures);
    section.append(element('h4', 'dashboard-label slide-section-title', title), list);
    return section;
  }

  // "+CHF 1,200 (+4.1%) VS NOV"; no change to show: null.
  function moneyChange(change, currency, versus, lowerIsBetter = false) {
    if (!change) return null;
    const share = change.percent != null ? ' (' + signedPercent(change.percent) + ')' : '';
    return { text: signedMoney(change.amount, currency, withoutCents) + share + ' ' + versus, value: change.amount, smallest: smallestShown(false), lowerIsBetter };
  }

  function rateText(value) {
    return value == null ? '—' : percent(value);
  }

  // CASH FLOW, SAVING, INVESTING and WEALTH, the same on a month's slide and a year's.
  // changes: optional change lines under income, expenses and surplus rate; returns: the
  // investment returns after GAIN, [label, percent]; versus: what the wealth change compares with.
  function slideContent(slide, currency, { changes = {}, returns, wealthEnd, versus }) {
    const smallestMoney = smallestShown(false);
    const performance = slide.performance;
    const hasInvestments = performance.accountCount > 0;
    const returnFigure = ([label, value]) =>
      slideFigure(label, hasInvestments && value != null ? signedPercent(value) : '—', hasInvestments && value != null ? { signed: { value, smallest: 0.05 } } : {});
    return [
      slideSection('CASH FLOW', [
        slideFigure('INCOME', money(slide.income, currency, withoutCents), { change: changes.income }),
        slideFigure('EXPENSES', money(slide.expenses, currency, withoutCents), { change: changes.expenses }),
        slideFigure('SURPLUS', money(slide.surplus, currency, withoutCents), { negative: { value: slide.surplus, smallest: smallestMoney } }),
        slideFigure('SURPLUS RATE', rateText(slide.surplusRate), { negative: { value: slide.surplusRate || 0, smallest: 0.05 }, change: changes.surplusRate }),
      ]),
      slideSection('SAVING', [
        slideFigure('SAVED', money(slide.saved, currency, withoutCents), { negative: { value: slide.saved, smallest: smallestMoney } }),
        slideFigure('SURPLUS SAVED', rateText(slide.surplusSaved)),
      ]),
      slideSection('INVESTING', [
        slideFigure('GAIN', hasInvestments ? signedMoney(performance.gain, currency, withoutCents) : '—', hasInvestments ? { signed: { value: performance.gain, smallest: smallestMoney } } : {}),
        ...returns.map(returnFigure),
      ]),
      slideSection('WEALTH · ' + (slide.isRunning ? 'TODAY' : wealthEnd), [
        slideFigure('NET WORTH', money(slide.netWorth, currency, withoutCents), { negative: { value: slide.netWorth, smallest: smallestMoney }, change: moneyChange(slide.netWorthChange, currency, versus) }),
        slideFigure('LIQUID NET WORTH', money(slide.liquidNetWorth, currency, withoutCents), {
          negative: { value: slide.liquidNetWorth, smallest: smallestMoney },
          change: moneyChange(slide.liquidNetWorthChange, currency, versus),
        }),
      ]),
    ];
  }

  // Under the slide's name: "TO DATE · 18 Dec" for the month or year in progress, else its
  // days, "1 – 30 Nov" or "1 Jan – 31 Dec" (the name says the year).
  function slideDates(slide, isYear) {
    const endDay = new Date(slide.endDate + 'T00:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
    if (slide.isRunning) return 'TO DATE · ' + endDay;
    return (isYear ? '1 Jan' : '1') + ' – ' + endDay;
  }

  function monthSlide(month, currency) {
    return {
      key: month.month,
      label: MaxFormat.monthName(Number(month.month.substring(5, 7))) + ' ' + month.month.substring(0, 4),
      dates: slideDates(month),
      figures: month,
      content: slideContent(month, currency, { returns: [['RETURN', month.performance.percent]], wealthEnd: 'END OF MONTH', versus: 'VS ' + shortMonthName(month.startDay) }),
    };
  }

  // The year in progress compares its income, expenses and surplus rate with the same months of
  // the year before: "VS JAN–NOV 2025"; a whole year: "VS 2025".
  function yearSlide(year, currency) {
    const against = year.cashFlowChange;
    const changes = {};
    if (against) {
      const months = against.monthCount === 12 ? '' : against.monthCount === 1 ? 'JAN ' : 'JAN–' + MaxFormat.monthName(against.monthCount).substring(0, 3) + ' ';
      const versus = 'VS ' + months + against.year;
      changes.income = moneyChange(against.income, currency, versus);
      changes.expenses = moneyChange(against.expenses, currency, versus, true);
      if (against.surplusRatePoints != null) {
        changes.surplusRate = { text: MaxFormat.signedPoints(against.surplusRatePoints) + ' ' + versus, value: against.surplusRatePoints, smallest: 0.05 };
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
          ['MARKET RETURN (TWR)', year.performance.timeWeightedReturn],
          ['YOUR RETURN (MWR)', year.performance.moneyWeightedReturn],
        ],
        wealthEnd: 'END OF YEAR',
        versus: 'VS ' + (year.year - 1),
      }),
    };
  }

  // The monthly and yearly cards: each its slides, the figures of each slide by key, its note
  // when there is nothing to show and its rates status.
  function performanceCard(name) {
    const card = {
      root: document.getElementById(name + '-slides'),
      empty: document.getElementById(name + '-empty'),
      status: document.getElementById(name + '-rates'),
      figuresByKey: new Map(),
    };
    card.slides = createSlides(card.root, () => showSlideRates(card));
    return card;
  }

  const monthCard = performanceCard('month');
  const yearCard = performanceCard('year');

  function renderPerformanceCard(card, slides) {
    card.figuresByKey = new Map(slides.map((slide) => [slide.key, slide.figures]));
    card.root.hidden = slides.length === 0;
    card.empty.hidden = slides.length > 0;
    if (slides.length) card.slides.render(slides);
    else card.status.hidden = true;
  }

  function renderPerformanceCards(currency, today) {
    const monthly = MaxValuation.buildMonthlyPerformance(data, rates, pastRatesByDay, today);
    renderPerformanceCard(monthCard, monthly.months.map((month) => monthSlide(month, currency)));
    const yearly = MaxValuation.buildYearlyPerformance(data, rates, pastRatesByDay, today);
    renderPerformanceCard(yearCard, yearly.years.map((year) => yearSlide(year, currency)));
  }

  // The slide shown values its days with their own rates: they load (once each), and the card
  // says so while they load, and in orange when they could not be loaded; today's stand in.
  function showSlideRates(card) {
    const figures = card.figuresByKey.get(card.slides.shownKey());
    if (!figures) return;
    const today = localToday();
    figures.ratesDays.forEach((day) => loadPastRatesOf(day, today));
    const failed = figures.missingDays.filter((day) => pastRatesByDay.has(day));
    const loadingDays = figures.missingDays.filter((day) => !pastRatesByDay.has(day));
    const daysText = (days) => days.map((day) => dayLabel(day, today)).join(' and ');
    let message = '';
    if (loadingDays.length) message = 'Loading the rates of ' + daysText(loadingDays) + '… Today’s stand in until then.';
    else if (failed.length) message = 'The rates of ' + daysText(failed) + ' could not be loaded: today’s stand in.';
    card.status.textContent = message;
    card.status.hidden = !message;
    card.status.classList.toggle('dashboard-rates-warning', !loadingDays.length && failed.length > 0);
  }

  // ==================== Loading ====================

  // Loads the rates of the day before each period shown (the period card's and the investments
  // card's), when what it shows needs them.
  function loadStartRates() {
    const today = localToday();
    if (MaxValuation.buildPeriod(data, period, rates, null, today).needsStartRates) loadPastRatesOf(MaxValuation.periodStartDay(period, today), today);
    if (MaxValuation.buildInvestmentPerformance(data, investmentsPeriod, rates, null, today).needsStartRates) {
      loadPastRatesOf(MaxValuation.periodStartDay(investmentsPeriod, today), today);
    }
  }

  async function loadPastRatesOf(day, today) {
    if (pastRatesByDay.has(day) || pastRatesLoading.has(day)) return;
    pastRatesLoading.add(day);
    const loaded = await MaxMarket.loadOn(day, today);
    pastRatesLoading.delete(day);
    pastRatesByDay.set(day, loaded);
    render();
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
    const profileId = profileIdFromAddress() || MaxCurrentProfile.read();
    if (!profileId) return goHome();

    loading = true;
    // Rates of a past day that could not be loaded are asked again.
    pastRatesByDay.forEach((loaded, day) => {
      if (!loaded) pastRatesByDay.delete(day);
    });
    if (!data) showView('loading');
    try {
      const [profiles, ...lists] = await Promise.all([ApiClient.listProfiles(), ...COLLECTIONS.map((collection) => ApiClient.listProfileData(profileId, collection))]);
      const profile = profiles.find((item) => item.id === profileId);
      if (!profile) return goHome();
      MaxCurrentProfile.save(profileId);

      data = { profile };
      COLLECTIONS.forEach((collection, index) => {
        data[DATA_KEYS[collection] || collection] = lists[index] || [];
      });

      const saved = MaxMarket.savedRates();
      if (saved) rates = saved.rates;
      showRefreshError(null);
      render();
      showView('content');
      loadStartRates();
      // Rates are asked only when something is in another currency or is metal.
      if (MaxValuation.buildDashboard(data, rates, localToday()).needsRates && !(saved && saved.isFresh)) await loadRates();
    } catch (error) {
      if (error.status === 401) return goToSignIn();
      // Not one of the user's profiles (deleted, or another user's).
      if (error.status === 404) {
        MaxCurrentProfile.save(null);
        return goHome();
      }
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
  MaxPullRefresh.enable({ refresh: start, isBusy: () => loading });

  document.querySelectorAll('[data-period]').forEach((button) => {
    button.addEventListener('click', () => {
      if (!data || button.dataset.period === period) return;
      period = button.dataset.period;
      render();
      loadStartRates();
    });
  });

  document.querySelectorAll('[data-investments-period]').forEach((button) => {
    button.addEventListener('click', () => {
      if (!data || button.dataset.investmentsPeriod === investmentsPeriod) return;
      investmentsPeriod = button.dataset.investmentsPeriod;
      render();
      loadStartRates();
    });
  });

  start();
})();
