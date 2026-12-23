/* ===== Max status page (max/status.html) =====
 *
 * Draws the report of js/status-report.js: one word on top (ALL GOOD, NEEDS A LOOK, PROBLEM) with
 * the reasons, the last 7 nights, the last run, the server and its prices, and the messages of the
 * runs. It only reads.
 *
 * Without a session: the sign in page. Without the key, or with one Randata refuses: the settings.
 * LOCK forgets the key. Times are the user's own. Text from Randata is written with textContent only.
 */

(() => {
  const SIGN_IN_PAGE = './';
  const SETTINGS_PAGE = 'settings.html';
  const TITLES = { good: 'ALL GOOD', attention: 'NEEDS A LOOK', problem: 'PROBLEM' };
  // Never color alone: a sign per state, named under the nights when it shows.
  const NIGHT_STATES = {
    finished: { sign: '✓', name: 'finished' },
    failures: { sign: '!', name: 'some assets failed' },
    missing: { sign: '✕', name: 'no finished run' },
    waiting: { sign: '…', name: 'not finished yet' },
  };
  const DAY_MS = 86400000;

  const loadingView = document.getElementById('status-loading');
  const contentView = document.getElementById('status-content');
  const refreshButton = document.getElementById('refresh-button');

  let loading = false;

  // ==================== Drawing ====================

  function element(tagName, className, text) {
    const node = document.createElement(tagName);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function dayOf(time) {
    const date = new Date(time);
    return date.getFullYear() + '-' + String(date.getMonth() + 1).padStart(2, '0') + '-' + String(date.getDate()).padStart(2, '0');
  }

  function clockOf(time) {
    return new Date(time).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  }

  // "today 07:10", "yesterday 22:38", "16 Dec 22:38".
  function momentOf(time) {
    const day = dayOf(time);
    const today = MaxFormat.localToday();
    if (day === today) return 'today ' + clockOf(time);
    if (day === dayOf(Date.now() - DAY_MS)) return 'yesterday ' + clockOf(time);
    return MaxFormat.dayLabel(day, today) + ' ' + clockOf(time);
  }

  function numberText(value) {
    return value.toLocaleString('en-GB', { maximumFractionDigits: 1 });
  }

  function drawFacts(listId, facts) {
    const rows = facts.map(([name, value]) => {
      const row = element('div', 'status-fact');
      row.append(element('dt', '', name), element('dd', '', value));
      return row;
    });
    document.getElementById(listId).replaceChildren(...rows);
  }

  function drawVerdict(report) {
    document.getElementById('verdict').dataset.level = report.level;
    document.getElementById('verdict-title').textContent = TITLES[report.level];
    document.getElementById('reasons').replaceChildren(
      ...report.reasons.map((reason) => {
        const item = element('li', '', reason.text);
        item.dataset.level = reason.level;
        return item;
      }),
    );
    document.getElementById('checked').textContent = 'Checked at ' + clockOf(Date.now());
  }

  function drawNights(nights) {
    const cells = nights.map((night) => {
      const state = NIGHT_STATES[night.state];
      const date = new Date(night.plannedAt);
      const cell = element('li', 'status-night');
      cell.dataset.state = night.state;
      const sign = element('span', 'status-night-sign', state.sign);
      sign.setAttribute('aria-hidden', 'true');
      const failed = night.run && night.run.failedSymbols.length ? ': ' + night.run.failedSymbols.join(', ') : '';
      cell.title = MaxFormat.shortDate(dayOf(night.plannedAt)) + ', ' + state.name + failed;
      cell.append(sign, element('span', 'status-night-day', date.toLocaleDateString('en-GB', { weekday: 'short' })), element('span', 'visually-hidden', cell.title));
      return cell;
    });
    document.getElementById('nights').replaceChildren(...cells);

    const shown = Object.keys(NIGHT_STATES).filter((name) => name !== 'finished' && nights.some((night) => night.state === name));
    document.getElementById('nights-legend').textContent = shown.map((name) => NIGHT_STATES[name].sign + ' ' + NIGHT_STATES[name].name).join(' · ');
  }

  function drawRun(report) {
    document.getElementById('run-panel').hidden = !report.nights;
    if (!report.nights) return;
    drawNights(report.nights);
    const facts = [];
    if (report.runningSince) facts.push(['RUNNING NOW', 'since ' + clockOf(report.runningSince)]);
    const { lastRun } = report;
    if (lastRun) {
      facts.push(['LAST FINISHED', momentOf(lastRun.finishedAt)]);
      facts.push(['TOOK', numberText(lastRun.minutes) + ' minutes']);
      if (lastRun.assets !== null) facts.push(['ASSETS', numberText(lastRun.assets) + ', ' + (lastRun.failedCount || 'none') + ' failed']);
      facts.push(['PRICES WRITTEN', numberText(lastRun.rows)]);
    } else {
      facts.push(['LAST FINISHED', 'not in the last 7 days']);
    }
    drawFacts('run-facts', facts);
  }

  function drawServer({ server, prices }) {
    const facts = [];
    if (server) {
      facts.push(['VERSION', server.version + ' (' + server.commit + ')']);
      facts.push(['ANSWERED IN', numberText(server.seconds) + ' seconds']);
    } else {
      facts.push(['SERVER', 'no answer']);
    }
    if (prices) {
      facts.push(['NEWEST PRICE', MaxFormat.dayLabel(prices.newestDate, MaxFormat.localToday())]);
      facts.push(['PRICES LOADED', momentOf(prices.loadedAt)]);
      facts.push(['ASSETS', numberText(prices.assets)]);
      const outdated = prices.outdatedAssets.map((asset) => asset.symbol + ' (' + (asset.last_date ? MaxFormat.dayLabel(asset.last_date, MaxFormat.localToday()) : 'no price') + ')');
      facts.push(['OUTDATED', outdated.join(', ') || 'none']);
    } else if (server) {
      facts.push(['PRICES', 'none']);
    }
    drawFacts('server-facts', facts);
  }

  function drawMessages({ nights, errors, warnings }) {
    document.getElementById('messages-panel').hidden = !nights;
    const errorItems = errors.map((error) => {
      const item = element('li', 'status-message');
      item.dataset.level = 'problem';
      item.append(element('span', 'status-message-title', 'Error, ' + momentOf(error.at)), element('span', 'status-message-text', error.message));
      return item;
    });
    const warningItems = warnings.map((warning) => {
      const item = element('li', 'status-message');
      item.append(element('span', 'status-message-title', numberText(warning.count) + ' × ' + warning.kind), element('span', 'status-message-text', 'Latest: ' + warning.latest));
      return item;
    });
    document.getElementById('messages').replaceChildren(...errorItems, ...warningItems);
    document.getElementById('messages-empty').hidden = errorItems.length + warningItems.length > 0;
  }

  // ==================== Loading ====================

  async function start() {
    if (loading) return;
    if (!ApiClient.hasSession()) return location.replace(SIGN_IN_PAGE);
    const key = MaxStatus.readKey();
    if (!key) return location.replace(SETTINGS_PAGE);

    loading = true;
    refreshButton.disabled = true;
    refreshButton.textContent = 'CHECKING…';
    const answers = await MaxStatus.load(key);
    if (answers.logs.status === 403) {
      MaxStatus.forgetKey();
      return location.replace(SETTINGS_PAGE);
    }
    const report = MaxStatus.createReport(answers, Date.now());
    drawVerdict(report);
    drawRun(report);
    drawServer(report);
    drawMessages(report);
    loadingView.hidden = true;
    contentView.hidden = false;
    refreshButton.disabled = false;
    refreshButton.textContent = 'REFRESH';
    loading = false;
  }

  // ==================== Events ====================

  refreshButton.addEventListener('click', start);
  MaxPullRefresh.enable({ refresh: start, isBusy: () => loading });
  document.getElementById('lock-button').addEventListener('click', () => {
    MaxStatus.forgetKey();
    location.replace(SETTINGS_PAGE);
  });

  start();
})();
