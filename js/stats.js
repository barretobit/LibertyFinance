/* ===== Max statistics tab (mgmt.html#stats) =====
 *
 * Asks the API who used Liberty Finance (GET /stats: counts only) and draws it: the figures and the
 * map (js/stats-map.js), then the days, places, hours, areas, devices and the server. Pointing at a
 * place in the list marks it on the map, and the other way round.
 *
 * While the tab is open it asks again every minute. Without a session: the sign in page.
 * Text from the API is written with textContent only. js/mgmt.js opens the tab.
 */

const MaxStatsTab = (() => {
  const SIGN_IN_PAGE = 'sign-in.html';
  const REFRESH_EVERY = 60000;
  const COUNT_UP_MILLISECONDS = 1100;
  const PLACES_SHOWN = 8;
  const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';

  const byId = (id) => document.getElementById(id);
  const tabPanel = byId('panel-stats');
  const loadingView = byId('stats-loading');
  const errorView = byId('stats-error');
  const contentView = byId('stats-content');
  const refreshError = byId('refresh-error');
  const mapTip = byId('map-tip');
  const daysChart = byId('days');
  const placesButton = byId('places-button');
  const periodButtons = [...tabPanel.querySelectorAll('[data-days]')];

  let days = 30;
  let report = null;
  // The latest question: an answer to an earlier one is not shown.
  let asked = 0;
  let loading = false;
  let loadedAt = 0;
  let shownVisits = 0;
  let countUp = 0;
  let pickedDay = null;
  let showsAllPlaces = false;

  // ==================== Helpers ====================

  function element(tagName, className, ...children) {
    const node = document.createElement(tagName);
    if (className) node.className = className;
    node.append(...children);
    return node;
  }

  function drawing(tagName, attributes) {
    const node = document.createElementNS(SVG_NAMESPACE, tagName);
    Object.entries(attributes).forEach(([name, value]) => node.setAttribute(name, String(value)));
    return node;
  }

  const numberText = (value) => MaxFormat.number(value);
  const countText = (count, one, many) => numberText(count) + ' ' + (count === 1 ? one : many);
  const hourText = (hour) => String(hour).padStart(2, '0') + ':00';

  function shareText(share) {
    return share > 0 && share < 0.01 ? '<1%' : MaxFormat.percent(Math.round(share * 100));
  }

  function timeText(milliseconds) {
    return milliseconds < 1000 ? numberText(milliseconds) + ' ms' : MaxFormat.number(milliseconds / 1000, { maximumFractionDigits: 1 }) + ' s';
  }

  // ==================== The figures and the map ====================

  function showVisits(visits) {
    cancelAnimationFrame(countUp);
    const target = byId('total-visits');
    const from = shownVisits;
    shownVisits = visits;
    if (from === visits || MaxPreferences.isCalm() || document.hidden) {
      target.textContent = numberText(visits);
      return;
    }
    const startedAt = performance.now();
    const step = (now) => {
      const share = Math.min(1, Math.max(0, (now - startedAt) / COUNT_UP_MILLISECONDS));
      target.textContent = numberText(Math.round(from + (visits - from) * (1 - (1 - share) ** 4)));
      if (share < 1) countUp = requestAnimationFrame(step);
    };
    countUp = requestAnimationFrame(step);
  }

  function drawFacts(listId, facts) {
    byId(listId).replaceChildren(...facts.map(([name, value]) => element('div', '', element('dt', '', name), element('dd', '', value))));
  }

  function drawFigures({ totals }) {
    showVisits(totals.visits);
    const online = byId('online-now');
    online.textContent = totals.onlineNow ? numberText(totals.onlineNow) + ' online now' : 'Nobody online now';
    online.classList.toggle('is-live', totals.onlineNow > 0);
    drawFacts('figures', [
      ['Visitors', numberText(totals.visitors)],
      ['Signed In', numberText(totals.signedInUsers)],
      ['Countries', numberText(totals.countries)],
      ['Cities', numberText(totals.cities)],
      ['Requests', numberText(totals.requests)],
      ['Programs and Bots', numberText(totals.otherRequests)],
    ]);
  }

  function placeLines(place) {
    const lines = [];
    if (place.visits) lines.push(countText(place.visits, 'visit', 'visits') + ', ' + countText(place.visitors, 'visitor', 'visitors'));
    if (place.requests) lines.push(countText(place.requests, 'request', 'requests'));
    if (place.otherRequests) lines.push(numberText(place.otherRequests) + ' by programs and bots');
    if (!place.isExact) lines.push('Only the country is known: drawn in its middle');
    return lines;
  }

  // The words beside the place that is pointed at, inside the map.
  function showTip(index, left, top, isInView) {
    document.querySelectorAll('.stats-place').forEach((row) => row.classList.toggle('is-marked', Number(row.dataset.index) === index));
    mapTip.hidden = !isInView;
    if (!isInView) return;
    const place = report.places[index];
    const title = place.detail ? place.name + ', ' + place.detail : place.name;
    mapTip.replaceChildren(element('strong', '', title), ...placeLines(place).map((line) => element('span', '', line)));
    const room = mapTip.offsetParent.clientWidth;
    const half = mapTip.offsetWidth / 2;
    mapTip.style.left = Math.min(room - half - 4, Math.max(half + 4, left)) + 'px';
    const isAbove = top - mapTip.offsetHeight - 12 >= 0;
    mapTip.style.top = (isAbove ? top - mapTip.offsetHeight - 12 : top + 36) + 'px';
  }

  const map = MaxStatsMap.create(byId('map'), { onPoint: showTip, onView: showZoom });

  // Another view of the map: the buttons do what is left to do.
  function showZoom(zoom, canZoomIn) {
    byId('zoom-in').disabled = !canZoomIn;
    byId('zoom-out').disabled = zoom === 1;
    byId('zoom-world').disabled = zoom === 1;
  }

  function drawClock() {
    const now = new Date().toISOString();
    byId('clock').dateTime = now;
    byId('clock').textContent = 'UTC ' + now.substring(11, 19);
  }

  // ==================== Day by day ====================

  function drawBars(barsId, mostId, counts) {
    const most = Math.max(...counts);
    byId(mostId).textContent = most ? 'at most ' + numberText(most) + ' a day' : 'none';
    byId(barsId).replaceChildren(
      ...counts.map((count) => {
        const bar = element('i', 'stats-bar');
        bar.style.setProperty('--share', most ? count / most : 0);
        bar.classList.toggle('is-empty', !count);
        return bar;
      }),
    );
  }

  function showDay(index) {
    pickedDay = index;
    for (const barsId of ['visits-bars', 'others-bars']) {
      [...byId(barsId).children].forEach((bar, barIndex) => bar.classList.toggle('is-picked', barIndex === index));
    }
    const readout = byId('days-readout');
    if (index === null) {
      readout.textContent = '';
      return;
    }
    const { day, visits, requests, otherRequests } = report.timeline[index];
    const label = MaxFormat.dayLabel(day, MaxFormat.localToday());
    readout.textContent = label + ': ' + countText(visits, 'visit', 'visits') + ', ' + countText(requests, 'request', 'requests') + ', ' + numberText(otherRequests) + ' by programs';
  }

  function drawDays({ timeline }) {
    drawBars('visits-bars', 'visits-most', timeline.map((day) => day.visits));
    drawBars('others-bars', 'others-most', timeline.map((day) => day.otherRequests));
    byId('first-day').textContent = MaxFormat.dayLabel(timeline[0].day, MaxFormat.localToday());
    showDay(pickedDay !== null && pickedDay < timeline.length ? pickedDay : null);
  }

  function pointToDay(event) {
    const box = byId('visits-bars').getBoundingClientRect();
    const index = Math.floor(((event.clientX - box.left) / box.width) * report.timeline.length);
    showDay(Math.min(report.timeline.length - 1, Math.max(0, index)));
  }

  // ==================== Places, hours, shares ====================

  function drawPlaces({ places }) {
    const most = Math.max(1, ...places.map((place) => place.visits));
    const shown = showsAllPlaces ? places : places.slice(0, PLACES_SHOWN);
    byId('places').replaceChildren(
      ...shown.map((place, index) => {
        const name = element('span', 'stats-place-name', place.name);
        if (place.detail) name.append(element('small', '', place.detail));
        const figures = place.visits ? countText(place.visits, 'visit', 'visits') : countText(place.otherRequests, 'request', 'requests') + ' by programs';
        const button = element('button', 'stats-place', name, element('span', 'stats-place-count', figures));
        button.type = 'button';
        button.dataset.index = index;
        button.style.setProperty('--share', place.visits / most);
        button.addEventListener('pointerenter', (event) => {
          if (event.pointerType === 'mouse') map.highlight(index);
        });
        button.addEventListener('pointerleave', (event) => {
          if (event.pointerType === 'mouse') map.highlight(null);
        });
        button.addEventListener('focus', () => map.highlight(index));
        button.addEventListener('click', () => {
          map.goTo(index);
          byId('map').scrollIntoView({ block: 'nearest', behavior: MaxPreferences.isCalm() ? 'auto' : 'smooth' });
        });
        return element('li', '', button);
      }),
    );
    if (!places.length) byId('places').append(element('li', 'stats-note', 'Nobody yet.'));
    placesButton.hidden = places.length <= PLACES_SHOWN;
    placesButton.textContent = showsAllPlaces ? 'Fewer' : 'All ' + numberText(places.length);
    placesButton.setAttribute('aria-expanded', String(showsAllPlaces));
  }

  // A ring of 24 bars, midnight on top; the middle names the hour pointed at, or the busiest one.
  function drawHours({ hours, busiestHour }) {
    const most = Math.max(1, ...hours);
    const picture = drawing('svg', { viewBox: '-110 -110 220 220', role: 'img', 'aria-label': hours.map((count, hour) => hourText(hour) + ' ' + count).join(', ') });
    const hourLine = drawing('text', { class: 'stats-hour-name', y: -2 });
    const countLine = drawing('text', { class: 'stats-hour-count', y: 18 });
    const tell = (hour) => {
      hourLine.textContent = hour === null ? 'None' : hourText(hour);
      countLine.textContent = hour === null ? '' : countText(hours[hour], 'request', 'requests');
    };
    picture.append(drawing('circle', { class: 'stats-hour-ring', r: 52 }), drawing('circle', { class: 'stats-hour-ring', r: 92 }));
    hours.forEach((count, hour) => {
      const group = drawing('g', { class: 'stats-hour', transform: 'rotate(' + (hour * 15 + 7.5) + ')' });
      if (hour === busiestHour) group.classList.add('is-busiest');
      const length = count ? 3 + 35 * (count / most) : 1.5;
      group.append(
        // The whole slice reacts, not only the bar.
        drawing('path', { class: 'stats-hour-slice', d: 'M-6.6 -50L-12.8 -98H12.8L6.6 -50z' }),
        drawing('rect', { class: 'stats-hour-bar', x: -4.5, y: -54 - length, width: 9, height: length, rx: Math.min(3, length / 2) }),
      );
      group.addEventListener('pointerenter', () => tell(hour));
      picture.append(group);
    });
    [[0, 0, -99], [6, 101, 3], [12, 0, 106], [18, -101, 3]].forEach(([hour, x, y]) => {
      const label = drawing('text', { class: 'stats-hour-mark', x, y });
      label.textContent = String(hour).padStart(2, '0');
      picture.append(label);
    });
    picture.append(hourLine, countLine);
    picture.addEventListener('pointerleave', () => tell(busiestHour));
    tell(busiestHour);
    byId('hours').replaceChildren(picture);
    byId('hours-note').textContent = busiestHour === null ? 'No requests in this period.' : 'Busiest from ' + hourText(busiestHour) + ' to ' + hourText((busiestHour + 1) % 24) + ', your time.';
  }

  function drawShares(listId, shares) {
    const rows = shares.map(({ name, count, share }) => {
      const row = element('li', '', element('span', 'stats-share-name', name), element('span', 'stats-share-count', numberText(count) + ' · ' + shareText(share)));
      row.style.setProperty('--share', share);
      return row;
    });
    byId(listId).replaceChildren(...(rows.length ? rows : [element('li', 'stats-note', 'None.')]));
  }

  function drawServer({ totals }) {
    const hasRequests = totals.requests > 0;
    drawFacts('server-facts', [
      ['Answers In', hasRequests ? timeText(totals.medianMs) : 'no requests'],
      ['95 Of 100 Within', hasRequests ? timeText(totals.slowMs) : 'no requests'],
      ['Errors', totals.errors ? numberText(totals.errors) : 'none'],
      ['Stopped for Too Many Requests', totals.refused ? numberText(totals.refused) : 'none'],
    ]);
  }

  function draw() {
    drawFigures(report);
    drawDays(report);
    drawPlaces(report);
    drawHours(report);
    drawShares('areas', report.areas);
    drawShares('systems', report.systems);
    drawShares('browsers', report.browsers);
    drawServer(report);
    byId('inexact-legend').hidden = !report.places.some((place) => place.position && !place.isExact);
    map.show(report);
  }

  // ==================== Loading ====================

  function messageOf(error) {
    return error.status === 404 ? 'The server does not have the statistics yet.' : error.message;
  }

  async function load() {
    if (!ApiClient.hasSession()) return location.replace(SIGN_IN_PAGE);
    const question = ++asked;
    loading = true;
    try {
      const answer = await ApiClient.request('GET', '/stats?days=' + days);
      if (question !== asked) return;
      report = MaxStatsReport.create(answer, new Date().getTimezoneOffset());
      loadingView.hidden = true;
      errorView.hidden = true;
      refreshError.hidden = true;
      contentView.hidden = false;
      draw();
    } catch (error) {
      if (question !== asked) return;
      if (error.status === 401) return location.replace(SIGN_IN_PAGE);
      loadingView.hidden = true;
      // What is on the page stays.
      const [view, message] = report ? [refreshError, refreshError] : [errorView, byId('stats-error-message')];
      message.textContent = messageOf(error);
      view.hidden = false;
    } finally {
      if (question === asked) {
        loading = false;
        loadedAt = Date.now();
      }
    }
  }

  // ==================== Events ====================

  periodButtons.forEach((button) =>
    button.addEventListener('click', () => {
      days = Number(button.dataset.days);
      pickedDay = null;
      periodButtons.forEach((other) => other.setAttribute('aria-pressed', String(other === button)));
      load();
    }),
  );

  daysChart.addEventListener('pointermove', pointToDay);
  daysChart.addEventListener('pointerdown', pointToDay);
  daysChart.addEventListener('pointerleave', (event) => {
    if (event.pointerType === 'mouse') showDay(null);
  });
  daysChart.addEventListener('keydown', (event) => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const last = report.timeline.length - 1;
    showDay(pickedDay === null ? last : Math.min(last, Math.max(0, pickedDay + step)));
  });

  placesButton.addEventListener('click', () => {
    showsAllPlaces = !showsAllPlaces;
    drawPlaces(report);
  });

  byId('zoom-in').addEventListener('click', () => map.zoomBy(true));
  byId('zoom-out').addEventListener('click', () => map.zoomBy(false));
  byId('zoom-world').addEventListener('click', () => map.showWorld());

  byId('retry-button').addEventListener('click', () => {
    errorView.hidden = true;
    loadingView.hidden = false;
    load();
  });

  function refreshWhenOld() {
    if (!document.hidden && !tabPanel.hidden && !loading && report && Date.now() - loadedAt >= REFRESH_EVERY) load();
  }
  setInterval(() => {
    drawClock();
    refreshWhenOld();
  }, 1000);
  document.addEventListener('visibilitychange', refreshWhenOld);

  // Numbers may be written another way now.
  MaxPreferences.onChange(() => {
    if (report) draw();
  });

  drawClock();
  return {
    open: () => {
      if (report) refreshWhenOld();
      else if (!loading) load();
    },
    refresh: load,
    isBusy: () => loading,
  };
})();
