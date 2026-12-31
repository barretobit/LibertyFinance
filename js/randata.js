/* ===== Max Randata tab (mgmt.html#randata) =====
 *
 * How Randata, the market data API, is doing: draws the report of js/randata-report.js (one word with
 * its reasons, the nightly runs, who uses it, the price histories, the server, the messages) and has
 * Randata do things: run the ingestion, download histories, load the prices again, add an asset. Each
 * is asked for first, and none deletes anything.
 *
 * Without the key, or with one Randata refuses, it says so and leads to the settings, where the key
 * is typed. LOCK forgets the key. js/mgmt.js opens the tab.
 */

const MaxRandataTab = (() => {
  const { byId, element, dayOf, clockOf, momentOf, numberText, countText, drawFacts, drawVerdict, message, drawList } = MaxManagementView;
  // Never color alone: a sign per state, named under the nights when it shows.
  const NIGHT_STATES = {
    finished: { sign: '✓', name: 'finished' },
    failures: { sign: '!', name: 'some assets failed' },
    missing: { sign: '✕', name: 'no finished run' },
    waiting: { sign: '…', name: 'not finished yet' },
  };
  const KIND_NAMES = { website: 'Website', program: 'Program', browser: 'Address opened by hand' };
  const CONSUMERS_SHOWN = 12;
  const QUESTIONS_SHOWN = 10;
  const HISTORIES_SHOWN = 25;
  // Randata refuses at once. A job that is not refused by then has started, and takes minutes.
  const REFUSAL_MILLISECONDS = 4000;

  const loadingView = byId('randata-loading');
  const contentView = byId('randata-content');
  const lockedView = byId('randata-locked');
  const refreshButton = byId('randata-refresh');
  const historyWords = byId('history-words');
  const assetForm = byId('asset-form');
  const assetSymbol = byId('asset-symbol');
  const assetType = byId('asset-type');
  const assetFound = byId('asset-found');

  let loading = false;
  let report = null;
  // The symbol that LOOK UP found on Yahoo: { symbol, name }.
  let found = null;

  // ==================== Drawing ====================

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
    byId('nights').replaceChildren(...cells);

    const shown = Object.keys(NIGHT_STATES).filter((name) => name !== 'finished' && nights.some((night) => night.state === name));
    byId('nights-legend').textContent = shown.map((name) => NIGHT_STATES[name].sign + ' ' + NIGHT_STATES[name].name).join(' · ');
  }

  function drawRun() {
    byId('run-panel').hidden = !report.nights;
    if (!report.nights) return;
    drawNights(report.nights);
    const facts = [];
    if (report.runningSince) facts.push(['Running Now', 'since ' + clockOf(report.runningSince)]);
    const { lastRun } = report;
    if (lastRun) {
      facts.push(['Last Finished', momentOf(lastRun.finishedAt)]);
      facts.push(['Took', numberText(lastRun.minutes) + ' minutes']);
      if (lastRun.assets !== null) facts.push(['Assets', numberText(lastRun.assets) + ', ' + (lastRun.failedCount || 'none') + ' failed']);
      facts.push(['Prices Written', numberText(lastRun.rows)]);
    } else {
      facts.push(['Last Finished', 'not in the last 7 days']);
    }
    drawFacts('run-facts', facts);
  }

  function drawServer() {
    const { server, prices } = report;
    const facts = [];
    if (server) {
      facts.push(['Version', server.version + ' (' + server.commit + ')']);
      facts.push(['Answered In', numberText(server.seconds) + ' seconds']);
    } else {
      facts.push(['Server', 'no answer']);
    }
    if (prices) {
      facts.push(['Newest Price', MaxFormat.dayLabel(prices.newestDate, MaxFormat.localToday())]);
      facts.push(['Prices Loaded', momentOf(prices.loadedAt)]);
      facts.push(['Assets', numberText(prices.assets)]);
      const outdated = prices.outdatedAssets.map((asset) => asset.symbol + ' (' + (asset.last_date ? MaxFormat.dayLabel(asset.last_date, MaxFormat.localToday()) : 'no price') + ')');
      facts.push(['Outdated', outdated.join(', ') || 'none']);
    } else if (server) {
      facts.push(['Prices', 'none']);
    }
    drawFacts('randata-facts', facts);
  }

  function drawMessages() {
    byId('messages-panel').hidden = !report.nights;
    drawList('messages', [
      ...report.errors.map((error) => message({ title: 'Error, ' + momentOf(error.at), text: error.message, level: 'problem' })),
      ...report.warnings.map((warning) => message({ title: numberText(warning.count) + ' × ' + warning.kind, text: 'Latest: ' + warning.latest })),
    ]);
  }

  function drawConsumers() {
    const { consumers, questions } = report;
    byId('consumers-panel').hidden = !consumers;
    if (consumers) {
      const total = consumers.reduce((sum, consumer) => sum + consumer.requests, 0);
      byId('consumers-total').textContent = countText(total, 'request', 'requests');
      drawList(
        'consumers',
        consumers.slice(0, CONSUMERS_SHOWN).map((consumer) => {
          const places = consumer.places.join('; ') + (consumer.morePlaces ? ' and ' + consumer.morePlaces + ' more' : '');
          const parts = [KIND_NAMES[consumer.kind], places, consumer.organizations.join(', '), 'last ' + momentOf(consumer.lastAt)];
          const item = message({ title: consumer.name, text: parts.filter(Boolean).join(' · ') });
          item.classList.add('status-share');
          item.style.setProperty('--share', String(consumer.requests / total));
          item.firstChild.append(element('span', 'status-count', numberText(consumer.requests)));
          return item;
        }),
      );
    }
    byId('questions-panel').hidden = !questions;
    if (!questions) return;
    drawList(
      'questions',
      questions.slice(0, QUESTIONS_SHOWN).map((question) => {
        const item = message({ title: question.path, text: question.failed ? question.failed + ' failed' : '' });
        item.firstChild.append(element('span', 'status-count', numberText(question.count)));
        return item;
      }),
    );
  }

  function historyText({ problem, firstDate, lastDate }) {
    if (problem === 'empty') return 'No prices.';
    const period = MaxFormat.shortDate(firstDate, true) + ' to ' + MaxFormat.shortDate(lastDate, true);
    if (problem === 'short') return period + '. It starts too late.';
    if (problem === 'outdated') return period + '. New prices are missing.';
    return period + '. Complete.';
  }

  function drawHistories() {
    const { histories } = report;
    byId('histories-panel').hidden = !histories;
    if (!histories) return;
    const matches = MaxRandata.findHistories(histories, historyWords.value);
    const items = matches.slice(0, HISTORIES_SHOWN).map((history) => {
      const item = element('li', 'setting-line status-history');
      const words = element('div', 'setting-text');
      words.append(element('p', 'setting-name', history.symbol), element('p', 'setting-value', history.name + ' · ' + historyText(history)));
      const button = element('button', 'home-panel-action', 'Download');
      button.type = 'button';
      button.setAttribute('aria-label', 'Download the history of ' + history.symbol);
      button.addEventListener('click', () => downloadHistory(history.symbol, button));
      item.append(words, button);
      return item;
    });
    const problemCount = histories.filter((history) => history.problem).length;
    byId('histories-count').textContent = countText(histories.length, 'asset', 'assets') + ', ' + (problemCount || 'none') + ' with a problem';
    byId('histories-empty').textContent = historyWords.value.trim() ? 'No asset with this name.' : 'All are complete and up to date.';
    byId('histories-more').textContent = matches.length > HISTORIES_SHOWN ? matches.length - HISTORIES_SHOWN + ' more. Search to find one.' : '';
    byId('missing-button').hidden = !histories.some((history) => history.problem === 'empty' || history.problem === 'short');
    drawList('histories', items);
  }

  // ==================== Loading ====================

  function showView(shown) {
    for (const view of [loadingView, contentView, lockedView]) view.hidden = view !== shown;
  }

  function lock() {
    MaxRandata.forgetKey();
    showView(lockedView);
  }

  async function load() {
    if (loading) return;
    const key = MaxRandata.readKey();
    if (!key) return showView(lockedView);

    loading = true;
    refreshButton.disabled = true;
    refreshButton.textContent = 'Checking…';
    const answers = await MaxRandata.load(key);
    loading = false;
    refreshButton.disabled = false;
    refreshButton.textContent = 'Refresh';
    // Locked meanwhile, or the key is refused.
    if (!MaxRandata.readKey() || answers.logs.status === 403) return lock();
    report = MaxRandata.createReport(answers, Date.now());
    drawVerdict('randata', report, 'Checked');
    drawRun();
    drawServer();
    drawConsumers();
    drawHistories();
    drawMessages();
    showView(contentView);
  }

  // ==================== What Randata is asked to do ====================

  // Null when it cannot be done, and then the note says why. The key may be gone by now.
  async function change(button, noteId, busyText, action) {
    const key = MaxRandata.readKey();
    if (!key) return void lock();
    const note = byId(noteId);
    button.disabled = true;
    note.textContent = busyText;
    const answer = await action(key);
    button.disabled = false;
    if (answer.status === 403) return void lock();
    if (answer.status === 200) return answer.body;
    note.textContent = 'Not done: ' + MaxRandata.detailOf(answer);
    return null;
  }

  // Jobs over many assets. Randata goes on with them when this page is closed.
  async function startJob(button, noteId, question, action) {
    if (!confirm(question)) return;
    const job = change(button, noteId, 'Starting…', action);
    const wait = new Promise((resolve) => setTimeout(() => resolve('started'), REFUSAL_MILLISECONDS));
    if ((await Promise.race([job, wait])) === 'started') {
      byId(noteId).textContent = 'Running. It takes some minutes, also when you close this page.';
      load();
    }
    if (!(await job)) return;
    byId(noteId).textContent = 'Done.';
    load();
  }

  async function downloadHistory(symbol, button) {
    if (!confirm('Download the whole history of ' + symbol + ' again?\n\nIt takes about a minute.')) return;
    const answer = await change(button, 'histories-note', 'Downloading ' + symbol + '…', (key) => MaxRandata.actions.downloadHistory(key, symbol));
    if (!answer) return;
    byId('histories-note').textContent = symbol + ': ' + countText(answer.rows_written, 'price', 'prices') + ' written.';
    load();
  }

  async function reloadPrices() {
    const answer = await change(byId('reload-button'), 'server-note', 'Loading…', MaxRandata.actions.reloadPrices);
    if (!answer) return;
    byId('server-note').textContent = 'Loaded ' + countText(answer.total_rows, 'price', 'prices') + ' of ' + countText(answer.symbols, 'asset', 'assets') + '.';
    load();
  }

  function forgetFound() {
    found = null;
    assetFound.hidden = true;
    byId('asset-note').textContent = '';
  }

  async function findAsset() {
    const symbol = assetSymbol.value.trim();
    forgetFound();
    if (!symbol) return assetSymbol.focus();
    const answer = await change(byId('asset-find'), 'asset-note', 'Looking…', (key) => MaxRandata.actions.findSymbol(key, symbol));
    // Something else was typed meanwhile.
    if (!answer || assetSymbol.value.trim() !== symbol) return;
    if (!answer.exists) return void (byId('asset-note').textContent = 'Yahoo Finance does not know ' + symbol + '.');
    const price = answer.latest_close === null ? '' : ', last price ' + MaxFormat.number(answer.latest_close, { maximumFractionDigits: 2 }) + ' ' + (answer.currency || '');
    byId('asset-note').textContent = (answer.name || answer.symbol) + price.trimEnd() + (answer.already_tracked ? '. Randata has it already.' : '.');
    if (answer.already_tracked) return;
    found = { symbol: answer.symbol, name: answer.name };
    assetType.value = answer.suggested_type || '';
    assetFound.hidden = false;
  }

  async function addAsset() {
    const { symbol, name } = found;
    if (!assetType.value) {
      byId('asset-note').textContent = 'Pick what it is.';
      return assetType.focus();
    }
    if (!confirm('Add ' + symbol + (name ? ' (' + name + ')' : '') + ' to Randata and download its history?\n\nIt takes about a minute. Every night it is updated from then on.')) return;
    const type = assetType.value;
    const answer = await change(byId('asset-add'), 'asset-note', 'Adding ' + symbol + '…', (key) => MaxRandata.actions.addAsset(key, { symbol, name, type }));
    if (!answer) return;
    assetForm.reset();
    forgetFound();
    byId('asset-note').textContent = answer.asset.symbol + ' added, with ' + countText(answer.rows_written, 'price', 'prices') + '.';
    load();
  }

  // ==================== Events ====================

  refreshButton.addEventListener('click', load);
  byId('lock-button').addEventListener('click', lock);
  byId('run-button').addEventListener('click', (event) =>
    startJob(event.currentTarget, 'run-note', 'Run the ingestion now?\n\nRandata gets the new prices of every asset from Yahoo Finance, as every night. It takes about 10 minutes.', MaxRandata.actions.runIngestion),
  );
  byId('missing-button').addEventListener('click', (event) =>
    startJob(event.currentTarget, 'histories-note', 'Download the history of every asset that lacks some of it?', MaxRandata.actions.downloadMissing),
  );
  byId('reload-button').addEventListener('click', reloadPrices);
  historyWords.addEventListener('input', drawHistories);
  assetSymbol.addEventListener('input', forgetFound);
  assetForm.addEventListener('submit', (event) => {
    event.preventDefault();
    // ENTER is LOOK UP too, the first button.
    if (found && event.submitter === byId('asset-add')) addAsset();
    else findAsset();
  });

  return {
    // What was checked before stays: REFRESH checks again. A key typed meanwhile opens the tab.
    open: () => {
      if (contentView.hidden) load();
    },
    refresh: load,
    isBusy: () => loading,
  };
})();
