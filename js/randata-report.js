/* ===== Max Randata report (js/randata-report.js) =====
 *
 * What the Randata tab (mgmt.html#randata) shows: whether Randata, the market data API (repository
 * Randata), works, who uses it and which price histories it has.
 * No page access: the key, the questions to Randata, and the rules that judge its answers.
 *
 * The key is Randata's admin key. Randata checks it, not Max. It is kept until the tab is
 * closed, or on this device when asked for; signing out forgets it (js/api-client.js).
 */

const MaxRandata = (() => {
  const RANDATA_URL = 'https://randata.runasp.net';
  // js/api-client.js removes it under the same name.
  const KEY_STORAGE = 'liberty-finance-max-status-key';
  // Randata stops when unused for some time and then takes a moment to start.
  const REQUEST_TIMEOUT_SECONDS = 30;
  // A history takes about a minute, all of them many.
  const CHANGE_TIMEOUT_SECONDS = 1800;

  // When Randata starts its nightly run (IngestionTimeUtc in Randata), and how long it may take.
  const NIGHTLY_RUN_HOUR_UTC = 21.5;
  const NIGHTLY_RUN_LONGEST_HOURS = 3;
  // Randata gives the logs of 7 days.
  const NIGHTS_SHOWN = 7;
  const ERRORS_SHOWN = 20;
  const CONSUMER_DAYS = 7;
  const REQUESTS_READ = 1000;
  const PLACES_SHOWN = 3;
  const HOUR_MS = 3600000;
  const DAY_MS = 24 * HOUR_MS;

  // The first words of the rows every nightly run writes (LogStore.cs and BulkJobs.cs in Randata).
  const RUN_STARTED = 'Daily ingestion started';
  const RUN_FINISHED = 'Daily ingestion finished';
  const RUN_ENDED_EARLY = /^Daily ingestion (stopped|failed)/;

  // ==================== The key ====================

  // Reading `localStorage` can fail by itself, when the browser blocks storage.
  const STORAGES = [() => sessionStorage, () => localStorage];

  function readKey() {
    for (const storage of STORAGES) {
      try {
        const key = storage().getItem(KEY_STORAGE);
        if (key) return key;
      } catch (storageError) {
        // blocked: as if there were no key
      }
    }
    return null;
  }

  function forgetKey() {
    for (const storage of STORAGES) {
      try {
        storage().removeItem(KEY_STORAGE);
      } catch (storageError) {
        // nothing stored
      }
    }
  }

  // remember: on this device, else until the tab is closed.
  function saveKey(key, remember) {
    forgetKey();
    try {
      (remember ? localStorage : sessionStorage).setItem(KEY_STORAGE, key);
    } catch (storageError) {
      // not kept
    }
  }

  // ==================== Questions to Randata ====================

  // { status, body, seconds }. status 0: no answer. body: null when it is not JSON.
  async function ask(path, key, { method = 'GET', body, timeoutSeconds = REQUEST_TIMEOUT_SECONDS } = {}) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutSeconds * 1000);
    const startedAt = Date.now();
    const answer = { status: 0, body: null, seconds: 0 };
    try {
      const headers = { Accept: 'application/json' };
      if (key) headers['X-Admin-Key'] = key;
      const options = { method, headers, credentials: 'omit', cache: 'no-store', signal: controller.signal };
      if (body !== undefined) {
        headers['Content-Type'] = 'application/json';
        options.body = JSON.stringify(body);
      }
      const response = await fetch(RANDATA_URL + path, options);
      answer.seconds = (Date.now() - startedAt) / 1000;
      answer.status = response.status;
      answer.body = await response.json();
    } catch (error) {
      // No answer, one that broke off, or one that is not JSON, such as an error page of the host.
      if (answer.status === 200) answer.status = 0;
    } finally {
      clearTimeout(timer);
    }
    return answer;
  }

  // 'valid', 'invalid', or 'unknown' when Randata cannot tell now. The question needs no
  // database, so the page also opens while the database is away.
  async function checkKey(key) {
    // A header takes only these characters, and so does a key.
    if (!/^[\x21-\x7e]+$/.test(key)) return 'invalid';
    const { status } = await ask('/finance/admin/cache/details', key);
    if (status === 200) return 'valid';
    return status === 403 ? 'invalid' : 'unknown';
  }

  // The answers createReport() reads.
  async function load(key) {
    const [health, prices, logs, coverage, sources, requests] = await Promise.all([
      ask('/health'),
      ask('/health/data'),
      ask('/finance/logs', key),
      ask('/finance/admin/assets/coverage', key),
      ask('/finance/admin/requests/sources?days=' + CONSUMER_DAYS, key),
      ask('/finance/admin/requests?limit=' + REQUESTS_READ, key),
    ]);
    // The logs come from the database. Without them: what is wrong with it?
    const needsCheck = health.status === 200 && logs.status !== 200 && logs.status !== 403;
    return { health, prices, logs, coverage, sources, requests, databaseCheck: needsCheck ? await ask('/finance/admin/database/check', key) : null };
  }

  // What the owner can have Randata do. Each answers as ask() does.
  const change = (path, key, body) => ask(path, key, { method: 'POST', body, timeoutSeconds: CHANGE_TIMEOUT_SECONDS });

  const actions = {
    runIngestion: (key) => change('/finance/admin/ingest-daily', key),
    downloadMissing: (key) => change('/finance/admin/backfill-missing', key),
    downloadHistory: (key, symbol) => change('/finance/admin/assets/' + encodeURIComponent(symbol) + '/backfill', key),
    reloadPrices: (key) => change('/finance/admin/cache/refresh', key),
    // On Yahoo, where Randata has its prices from. It changes nothing.
    findSymbol: (key, symbol) => ask('/finance/admin/assets/check?symbol=' + encodeURIComponent(symbol), key),
    // With its history.
    addAsset: (key, { symbol, name, type }) => change('/finance/admin/assets/onboard', key, { symbol, name, asset_type: type }),
  };

  // ==================== The rules ====================

  // Randata writes "2026-12-23 21:38:41", in UTC.
  function timeOf(log) {
    return Date.parse(log.recorded_at.replace(' ', 'T') + 'Z');
  }

  // What Randata says went wrong, as the end of a sentence.
  function detailOf(answer) {
    if (!answer.status) return 'no answer.';
    const detail = answer.body && typeof answer.body.detail === 'string' ? answer.body.detail : 'status ' + answer.status;
    return detail.replace(/\.?$/, '.');
  }

  // The last moment, now or earlier, at which a nightly run should have started.
  function lastPlannedRun(now) {
    const today = Math.floor(now / DAY_MS) * DAY_MS + NIGHTLY_RUN_HOUR_UTC * HOUR_MS;
    return today <= now ? today : today - DAY_MS;
  }

  // "Daily ingestion finished in 8.7 minutes: 262 symbols, 35624 rows written, 1 failed (3861.T); ..."
  function readRun(log) {
    const failed = /(\d+) failed(?: \(([^)]*)\))?/.exec(log.message) || [];
    const symbols = /(\d+) symbols/.exec(log.message);
    return {
      finishedAt: timeOf(log),
      minutes: (log.duration_ms || 0) / 60000,
      rows: log.rows_written || 0,
      assets: symbols ? Number(symbols[1]) : null,
      failedCount: Number(failed[1] || 0),
      failedSymbols: failed[2] ? failed[2].split(', ') : [],
    };
  }

  // One per planned run, the oldest first. A run that Randata made up for later, up to the next
  // planned one, counts for its night. state: 'finished', 'failures' (some assets failed),
  // 'missing', or 'waiting' while the last one still has time.
  function readNights(finishedLogs, now) {
    const lastPlanned = lastPlannedRun(now);
    return Array.from({ length: NIGHTS_SHOWN }, (unused, index) => {
      const plannedAt = lastPlanned - (NIGHTS_SHOWN - 1 - index) * DAY_MS;
      const log = finishedLogs.find((finished) => timeOf(finished) >= plannedAt && timeOf(finished) < plannedAt + DAY_MS);
      const run = log ? readRun(log) : null;
      let state = 'missing';
      if (run) state = run.failedCount ? 'failures' : 'finished';
      else if (now - plannedAt < NIGHTLY_RUN_LONGEST_HOURS * HOUR_MS) state = 'waiting';
      return { plannedAt, state, run };
    });
  }

  // When the run that works now started, or null.
  function readRunningSince(logs, now) {
    const last = logs.find((log) => log.message.startsWith(RUN_STARTED) || log.message.startsWith(RUN_FINISHED) || RUN_ENDED_EARLY.test(log.message));
    const isRunning = last && last.message.startsWith(RUN_STARTED) && now - timeOf(last) < NIGHTLY_RUN_LONGEST_HOURS * HOUR_MS;
    return isRunning ? timeOf(last) : null;
  }

  // What a message is about, without its symbol and numbers: "Skipped invalid bars".
  function kindOf(log) {
    // The symbol as a word of its own: "C" is also in "OHLC".
    const words = log.message.split(' ');
    const symbolAt = words.findIndex((word) => word.replace(/[:.]$/, '') === log.symbol);
    const start = symbolAt > 0 ? words.slice(0, symbolAt).join(' ') : log.message.split(':')[0];
    return start.replace(/ after [\d.]+ minutes/, '').replace(/\d[\d.,]*/g, '').replace(/\s+/g, ' ').trim().replace(/( (for|of|on))+$/, '');
  }

  // [{ kind, count, latest }], the most frequent first. Runs are shown on their own.
  function countWarnings(logs) {
    const kinds = new Map();
    for (const log of logs) {
      if (log.level !== 'WARNING' || log.message.startsWith(RUN_FINISHED)) continue;
      const kind = kindOf(log);
      if (!kinds.has(kind)) kinds.set(kind, { kind, count: 0, latest: log.message });
      kinds.get(kind).count++;
    }
    return [...kinds.values()].sort((first, second) => second.count - first.count);
  }

  // Without "https://" for a website. A program says its name itself, so it is a hint, no proof.
  function consumerOf({ source, user_agent: userAgent }) {
    if (source) return { name: source.replace(/^https?:\/\//, ''), kind: 'website' };
    if (!userAgent) return { name: 'Unknown Program', kind: 'program' };
    const bot = /compatible;\s*([^/;)]+)/.exec(userAgent);
    if (bot) return { name: bot[1].trim(), kind: 'program' };
    if (userAgent.startsWith('Mozilla/')) return { name: 'Browser', kind: 'browser' };
    return { name: userAgent.split(/[/\s(]/)[0] || 'Unknown Program', kind: 'program' };
  }

  function addTo(counts, name, count) {
    if (name) counts.set(name, (counts.get(name) || 0) + count);
  }

  const mostFirst = (counts) => [...counts].sort((first, second) => second[1] - first[1]).map(([name]) => name);

  // One per website or program, the most active first. Randata tells them apart by place too.
  function readConsumers(sources) {
    const consumers = new Map();
    for (const row of sources) {
      const { name, kind } = consumerOf(row);
      const id = kind + ' ' + name;
      if (!consumers.has(id)) consumers.set(id, { name, kind, requests: 0, lastAt: 0, places: new Map(), organizations: new Map() });
      const consumer = consumers.get(id);
      consumer.requests += row.requests;
      consumer.lastAt = Math.max(consumer.lastAt, timeOf({ recorded_at: row.last_at }));
      addTo(consumer.places, [row.city, row.country].filter(Boolean).join(', '), row.requests);
      addTo(consumer.organizations, row.organization, row.requests);
    }
    return [...consumers.values()]
      .sort((first, second) => second.requests - first.requests)
      .map((consumer) => ({
        ...consumer,
        places: mostFirst(consumer.places).slice(0, PLACES_SHOWN),
        morePlaces: Math.max(0, consumer.places.size - PLACES_SHOWN),
        organizations: mostFirst(consumer.organizations).slice(0, PLACES_SHOWN),
      }));
  }

  // "/finance/stocks/AAPL/history" and the same of another stock are one kind of question.
  function questionOf(path) {
    return path
      .replace(/^\/finance\/history\/year\/[^/]+/, '/finance/history/year/{year}')
      .replace(/^\/finance\/(?!history\/)([a-z-]+)\/[^/]+/, '/finance/$1/{symbol}');
  }

  // [{ path, count, failed }], the most frequent first, without the questions of this page.
  function readQuestions(requests) {
    const questions = new Map();
    for (const { path, status_code: status } of requests) {
      if (path.startsWith('/finance/admin/') || path.startsWith('/finance/logs')) continue;
      const question = questionOf(path);
      if (!questions.has(question)) questions.set(question, { path: question, count: 0, failed: 0 });
      questions.get(question).count++;
      if (status >= 400) questions.get(question).failed++;
    }
    return [...questions.values()].sort((first, second) => second.count - first.count);
  }

  // One per asset, by symbol. problem: null, 'empty', 'short' (starts too late) or 'outdated'.
  function readHistories(assets, outdatedAssets) {
    const outdated = new Set(outdatedAssets.map((asset) => asset.symbol));
    return assets
      .map((asset) => {
        let problem = null;
        if (!asset.first_date) problem = 'empty';
        else if (!asset.is_complete) problem = 'short';
        else if (outdated.has(asset.symbol)) problem = 'outdated';
        return { symbol: asset.symbol, name: asset.name, type: asset.asset_type, firstDate: asset.first_date, lastDate: asset.last_date, problem };
      })
      .sort((first, second) => first.symbol.localeCompare(second.symbol));
  }

  // Those to show: what matches the words typed, else those with a problem.
  function findHistories(histories, words) {
    const wanted = words.trim().toLowerCase();
    if (!wanted) return histories.filter((history) => history.problem);
    return histories.filter((history) => history.symbol.toLowerCase().includes(wanted) || history.name.toLowerCase().includes(wanted));
  }

  function countOf(count, singular, plural) {
    return count + ' ' + (count === 1 ? singular : plural);
  }

  // Everything the tab shows. level: 'good', 'attention' or 'problem', the worst of `reasons`.
  // What Randata does not answer, as an older version of it, is null and not shown.
  function createReport({ health, prices, logs, databaseCheck, coverage, sources, requests }, now) {
    const reasons = [];
    const addReason = (level, text) => reasons.push({ level, text });
    const report = { reasons, server: null, prices: null, nights: null, lastRun: null, runningSince: null, errors: [], warnings: [], consumers: null, questions: null, histories: null };

    if (health.status === 200) {
      report.server = { version: health.body.version, commit: health.body.commit, seconds: health.seconds };
    } else {
      addReason('problem', health.status ? 'Randata has an error: ' + detailOf(health) : 'Randata does not answer, or this device has no connection.');
    }

    if (prices.body && prices.body.newest_date) {
      const { status, newest_date: newestDate, loaded_at: loadedAt, assets, outdated_assets: outdatedAssets } = prices.body;
      report.prices = { newestDate, loadedAt: Date.parse(loadedAt), assets, outdatedAssets };
      if (status !== 'ok') addReason('problem', 'The prices are outdated: the newest is of ' + newestDate + '.');
      if (outdatedAssets.length) addReason('attention', countOf(outdatedAssets.length, 'asset has', 'assets have') + ' no price of the last days.');
    } else if (report.server) {
      addReason('problem', 'Randata has no prices to give: ' + detailOf(prices));
    }

    if (logs.status === 200) {
      // The newest first.
      const rows = logs.body.logs;
      const finishedLogs = rows.filter((log) => log.message.startsWith(RUN_FINISHED));
      report.nights = readNights(finishedLogs, now);
      report.lastRun = finishedLogs.length ? readRun(finishedLogs[0]) : null;
      report.runningSince = readRunningSince(rows, now);
      report.errors = rows.filter((log) => log.level === 'ERROR').slice(0, ERRORS_SHOWN).map((log) => ({ at: timeOf(log), message: log.message }));
      report.warnings = countWarnings(rows);

      const lastNight = report.nights[NIGHTS_SHOWN - 1];
      if (lastNight.state === 'missing') {
        if (report.runningSince) addReason('attention', 'The last nightly run is late. It is running now.');
        else addReason('problem', 'The last nightly run did not finish.');
      }
      const missedCount = report.nights.slice(0, -1).filter((night) => night.state === 'missing').length;
      if (missedCount) addReason('attention', 'No finished run on ' + missedCount + ' of the ' + (NIGHTS_SHOWN - 1) + ' nights before the last.');
      if (report.lastRun && report.lastRun.failedCount) {
        const { failedCount, failedSymbols } = report.lastRun;
        addReason('attention', countOf(failedCount, 'asset', 'assets') + ' failed in the last run' + (failedSymbols.length ? ': ' + failedSymbols.join(', ') : '') + '.');
      }
    } else if (report.server) {
      const conclusion = databaseCheck && databaseCheck.status === 200 ? databaseCheck.body.conclusion : detailOf(logs);
      addReason('problem', 'The logs cannot be read from the database. ' + conclusion);
    }

    if (coverage && coverage.status === 200) {
      report.histories = readHistories(coverage.body.assets, report.prices ? report.prices.outdatedAssets : []);
      const incompleteCount = report.histories.filter((history) => history.problem === 'empty' || history.problem === 'short').length;
      if (incompleteCount) addReason('attention', countOf(incompleteCount, 'asset has', 'assets have') + ' an incomplete price history.');
    }
    if (sources && sources.status === 200) report.consumers = readConsumers(sources.body.sources);
    if (requests && requests.status === 200) report.questions = readQuestions(requests.body.requests);

    reasons.sort((first, second) => (second.level === 'problem') - (first.level === 'problem'));
    report.level = reasons.length ? reasons[0].level : 'good';
    return report;
  }

  return { CONSUMER_DAYS, readKey, saveKey, forgetKey, checkKey, load, actions, detailOf, createReport, findHistories };
})();
