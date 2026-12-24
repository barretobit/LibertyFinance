/* ===== Max Wall Street market data (max/js/wall-street-store.js) =====
 *
 * Randata's market data for the Wall Street page, kept on this device so the page opens at
 * once, also offline, and a phone does not download it again on every visit:
 *   - The market overview (GET /finance/overview, ~50 KB over the wire): every asset's
 *     latest close and the closes its changes are measured from. Shown from the copy kept
 *     here, then fetched again in the background when older than FRESH_MINUTES.
 *   - One asset's daily closes (GET /finance/overview/{symbol}, up to 10 years), fetched only
 *     when the page opens that asset. The last SYMBOLS_KEPT opened are kept, the one opened
 *     longest ago dropped first; one older than CLOSES_FRESH_HOURS is fetched again.
 *
 * Kept in IndexedDB, the browser's database: it outlives the app being closed (a phone
 * closes installed apps in the background, which empties their memory), holds far more than
 * localStorage and works in the installed app. Safari deletes a website's data after 7 days
 * without a visit, but not an app added to the Home Screen; keep() also asks the browser to
 * keep it when space runs low. Where IndexedDB is blocked (private windows) the data lives in
 * memory for the visit. Only market prices are kept here, never account data.
 */

const MaxWallStreetStore = (() => {
  const DATABASE_NAME = 'liberty-finance-max-wall-street';
  const DATABASE_VERSION = 1;
  const OVERVIEW_STORE = 'overview';
  const CLOSES_STORE = 'closes';
  const OVERVIEW_KEY = 'latest';
  const FRESH_MINUTES = 30;
  const CLOSES_FRESH_HOURS = 12;
  const SYMBOLS_KEPT = 30;
  // Randata stops when unused for some time and then takes a moment to start.
  const REQUEST_TIMEOUT_SECONDS = 30;

  // The Randata address (a test may point it elsewhere).
  const settings = { randataUrl: 'https://randata.runasp.net' };
  // Used when IndexedDB cannot be opened.
  const inMemory = { [OVERVIEW_STORE]: new Map(), [CLOSES_STORE]: new Map() };
  let databasePromise = null;

  // ==================== IndexedDB ====================

  function openDatabase() {
    if (!databasePromise) {
      databasePromise = new Promise((resolve) => {
        try {
          const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
          request.onupgradeneeded = () => {
            const database = request.result;
            if (!database.objectStoreNames.contains(OVERVIEW_STORE)) database.createObjectStore(OVERVIEW_STORE);
            if (!database.objectStoreNames.contains(CLOSES_STORE)) database.createObjectStore(CLOSES_STORE);
          };
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => resolve(null);
          request.onblocked = () => resolve(null);
        } catch (error) {
          resolve(null);
        }
      });
    }
    return databasePromise;
  }

  // One request on a store: its result, or undefined when it failed.
  async function onStore(storeName, mode, run) {
    const database = await openDatabase();
    if (!database) return run(null);
    return new Promise((resolve) => {
      try {
        const transaction = database.transaction(storeName, mode);
        const request = run(transaction.objectStore(storeName));
        transaction.oncomplete = () => resolve(request ? request.result : undefined);
        transaction.onerror = () => resolve(undefined);
        transaction.onabort = () => resolve(undefined);
      } catch (error) {
        resolve(undefined);
      }
    });
  }

  async function read(storeName, key) {
    const result = await onStore(storeName, 'readonly', (store) => (store ? store.get(key) : null));
    return result === undefined || result === null ? inMemory[storeName].get(key) || null : result;
  }

  async function write(storeName, key, value) {
    inMemory[storeName].set(key, value);
    await onStore(storeName, 'readwrite', (store) => (store ? store.put(value, key) : null));
  }

  async function keys(storeName) {
    const result = await onStore(storeName, 'readonly', (store) => (store ? store.getAllKeys() : null));
    return Array.isArray(result) ? result : [...inMemory[storeName].keys()];
  }

  async function remove(storeName, key) {
    inMemory[storeName].delete(key);
    await onStore(storeName, 'readwrite', (store) => (store ? store.delete(key) : null));
  }

  // ==================== Randata ====================

  async function fetchJson(path) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_SECONDS * 1000);
    try {
      const response = await fetch(settings.randataUrl + path, { signal: controller.signal, credentials: 'omit' });
      if (!response.ok) {
        const error = new Error(response.status === 404 ? 'Randata has no prices for it' : 'Randata answered ' + response.status);
        error.status = response.status;
        throw error;
      }
      return await response.json();
    } catch (error) {
      if (error.name === 'AbortError') throw new Error('Randata did not answer in time');
      if (error instanceof TypeError) throw new Error('Randata cannot be reached');
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }

  // ==================== The overview ====================

  // Randata answers without any asset while it has no prices loaded: that is not an overview.
  function hasAssets(overview) {
    return Boolean(overview) && Array.isArray(overview.assets) && overview.assets.length > 0;
  }

  // The overview kept on this device ({ overview, fetchedAt, isFresh }), or null.
  async function savedOverview() {
    const saved = await read(OVERVIEW_STORE, OVERVIEW_KEY);
    if (!saved || !hasAssets(saved.overview)) return null;
    return { ...saved, isFresh: Date.now() - saved.fetchedAt < FRESH_MINUTES * 60 * 1000 };
  }

  // A new overview from Randata, kept on this device. Throws when Randata fails or has no
  // prices: the copy kept stays.
  async function fetchOverview() {
    const overview = await fetchJson('/finance/overview');
    if (!hasAssets(overview)) throw new Error('Randata has no market data at the moment');
    const saved = { overview, fetchedAt: Date.now() };
    await write(OVERVIEW_STORE, OVERVIEW_KEY, saved);
    return { ...saved, isFresh: true };
  }

  // ==================== One asset's closes ====================

  // Keeps the SYMBOLS_KEPT assets opened last.
  async function prune() {
    const symbols = await keys(CLOSES_STORE);
    if (symbols.length <= SYMBOLS_KEPT) return;
    const kept = await Promise.all(symbols.map((symbol) => read(CLOSES_STORE, symbol)));
    const byUse = kept.filter(Boolean).sort((first, second) => (second.usedAt || 0) - (first.usedAt || 0));
    await Promise.all(byUse.slice(SYMBOLS_KEPT).map((entry) => remove(CLOSES_STORE, entry.symbol)));
  }

  // One asset's daily closes ({ symbol, date: [], close: [], fetchedAt }): the copy kept here
  // when fresh, else from Randata; when Randata fails, the copy kept here however old. Throws
  // only when there is neither.
  // close is lowered by later dividends, so its changes include them; realClose is the price traded
  // on the day (null on the newest day of some exchanges).
  async function closesOf(symbol, { force = false } = {}) {
    const saved = await read(CLOSES_STORE, symbol);
    const usedAt = Date.now();
    // One kept before realClose was added is fetched again.
    if (saved && saved.realClose && !force && usedAt - saved.fetchedAt < CLOSES_FRESH_HOURS * 3600 * 1000) {
      write(CLOSES_STORE, symbol, { ...saved, usedAt });
      return saved;
    }
    try {
      const answer = await fetchJson('/finance/overview/' + encodeURIComponent(symbol));
      const entry = { symbol, date: answer.date || [], close: answer.close || [], realClose: answer.real_close || [], fetchedAt: usedAt, usedAt };
      await write(CLOSES_STORE, symbol, entry);
      prune();
      return entry;
    } catch (error) {
      if (saved) return saved;
      throw error;
    }
  }

  // Asks the browser to keep this data when space runs low (no prompt; may say no).
  function keep() {
    try {
      if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    } catch (error) {
      // kept as long as the browser allows
    }
  }

  return { settings, FRESH_MINUTES, SYMBOLS_KEPT, savedOverview, fetchOverview, closesOf, keep };
})();
