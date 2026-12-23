/* ===== Max status report (max/js/status-report.js) =====
 *
 * What status.html shows: whether Randata, the market data API (repository Randata), works.
 * No page access: the key, the questions to Randata, and the rules that judge its answers.
 *
 * The key is Randata's admin key. Randata checks it, not Max. It is kept until the tab is
 * closed, or on this device when asked for; signing out forgets it (js/api-client.js).
 */

const MaxStatus = (() => {
  const RANDATA_URL = 'https://randata.runasp.net';
  // js/api-client.js removes it under the same name.
  const KEY_STORAGE = 'liberty-finance-max-status-key';
  // Randata stops when unused for some time and then takes a moment to start.
  const REQUEST_TIMEOUT_SECONDS = 30;

  // When Randata starts its nightly run (IngestionTimeUtc in Randata), and how long it may take.
  const NIGHTLY_RUN_HOUR_UTC = 21.5;
  const NIGHTLY_RUN_LONGEST_HOURS = 3;
  // Randata gives the logs of 7 days.
  const NIGHTS_SHOWN = 7;
  const ERRORS_SHOWN = 20;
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
  async function ask(path, key) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_SECONDS * 1000);
    const startedAt = Date.now();
    const answer = { status: 0, body: null, seconds: 0 };
    try {
      const headers = { Accept: 'application/json' };
      if (key) headers['X-Admin-Key'] = key;
      const response = await fetch(RANDATA_URL + path, { headers, credentials: 'omit', cache: 'no-store', signal: controller.signal });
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
    const [health, prices, logs] = await Promise.all([ask('/health'), ask('/health/data'), ask('/finance/logs', key)]);
    // The logs come from the database. Without them: what is wrong with it?
    const needsCheck = health.status === 200 && logs.status !== 200 && logs.status !== 403;
    return { health, prices, logs, databaseCheck: needsCheck ? await ask('/finance/admin/database/check', key) : null };
  }

  // ==================== The rules ====================

  // Randata writes "2026-12-23 21:38:41", in UTC.
  function timeOf(log) {
    return Date.parse(log.recorded_at.replace(' ', 'T') + 'Z');
  }

  // What Randata says went wrong, as the end of a sentence.
  function detailOf(answer) {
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

  function countOf(count, singular, plural) {
    return count + ' ' + (count === 1 ? singular : plural);
  }

  // Everything the page shows. level: 'good', 'attention' or 'problem', the worst of `reasons`.
  function createReport({ health, prices, logs, databaseCheck }, now) {
    const reasons = [];
    const addReason = (level, text) => reasons.push({ level, text });
    const report = { reasons, server: null, prices: null, nights: null, lastRun: null, runningSince: null, errors: [], warnings: [] };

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

    reasons.sort((first, second) => (second.level === 'problem') - (first.level === 'problem'));
    report.level = reasons.length ? reasons[0].level : 'good';
    return report;
  }

  return { readKey, saveKey, forgetKey, checkKey, load, createReport };
})();
