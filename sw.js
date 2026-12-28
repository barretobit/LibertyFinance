/* ===== Max service worker =====
 *
 * Its scope is the whole site. Requests for Luc's files (luc/) pass straight through: they are never
 * kept here.
 *
 * Network first, cache fallback: the latest version when online, still opens offline.
 * GitHub Pages lets browsers reuse files for 10 minutes (max-age=600), which can mix a new
 * index.html with an old app.js right after a deploy. So every fetch here asks the server
 * ("no-cache"): unchanged files come back as a cheap 304. Only the fonts are answered from the
 * device first, so a page never draws its text before them: they never change (a new font gets
 * a new file name).
 *
 * One copy of each file is kept, the latest, whatever follows the "?" in its address: a page asks
 * for "css/app.css?v=43" and a day later for "?v=44", and both are css/app.css here. Offline,
 * every page then finds the newest file it had, never one from an older release.
 *
 * Only Max's own files are cached. Calls to the LibertyFinance API and, on the management page, Randata (other origins)
 * pass straight through: account data is never stored by the service worker.
 *
 * When the server sends a page to another address (barretobit.github.io to libertyfinance.ch), the
 * browser gets that answer as it is and goes there itself. A page fetched from the other address
 * and given under this one is refused by browsers.
 *
 * Raise the number in CACHE with every release: the device then fetches all FILES again, so
 * offline also the pages not opened since the release match the new styles. Other apps on the same site (Evens, for
 * example) share the browser's cache storage, so on activate only older Max caches
 * (CACHE_PREFIX) are deleted.
 */

const CACHE_PREFIX = 'liberty-finance-max-';
const CACHE = CACHE_PREFIX + 'v44';
const FILES = [
  './',
  'index.html',
  'sign-in.html',
  'disclaimer.html',
  'privacy.html',
  'terms.html',
  'home.html',
  'dashboard.html',
  'incomes.html',
  'expenses.html',
  'portfolios.html',
  'debts.html',
  'goals.html',
  'settings.html',
  'wall-street.html',
  'mgmt.html',
  'game.html',
  'manifest.json',
  'version.txt',
  'css/app.css',
  'css/landing.css',
  'css/sign-in.css',
  'css/navigation.css',
  'css/settings.css',
  'css/home-buttons.css',
  'fonts/oswald.woff2',
  'fonts/share-tech-mono.woff2',
  'css/wall-street.css',
  'css/mgmt.css',
  'css/status.css',
  'css/stats.css',
  'css/game.css',
  'css/game-settings.css',
  'js/api-client.js',
  'js/forms.js',
  'js/current-profile.js',
  'js/landing.js',
  'js/goatcounter.js',
  'js/app.js',
  'js/home-buttons.js',
  'js/home.js',
  'js/market.js',
  'js/valuation.js',
  'js/pull-refresh.js',
  'js/preferences.js',
  'js/preferences-sync.js',
  'js/navigation.js',
  'js/dashboard-cards.js',
  'js/wealth-chart.js',
  'js/dashboard.js',
  'js/format.js',
  'js/year-chart.js',
  'js/money.js',
  'js/transactions.js',
  'js/assets.js',
  'js/asset-panel.js',
  'js/asset-picker.js',
  'js/quick-update.js',
  'js/portfolios.js',
  'js/export.js',
  'js/debts.js',
  'js/goals.js',
  'js/preference-choices.js',
  'js/settings-preferences.js',
  'js/settings.js',
  'js/wall-street-figures.js',
  'js/wall-street-store.js',
  'js/wall-street.js',
  'js/mgmt-view.js',
  'js/status-report.js',
  'js/status.js',
  'js/world-map.js',
  'js/stats-report.js',
  'js/stats-map.js',
  'js/stats.js',
  'js/randata-report.js',
  'js/randata.js',
  'js/mgmt.js',
  'js/game-api.js',
  'js/game-format.js',
  'js/game-flags.js',
  'js/game-elements.js',
  'js/game-chart.js',
  'js/game-payoff.js',
  'js/game-store.js',
  'js/game-actions.js',
  'js/colors.js',
  'js/wallpapers.js',
  'js/appearance-options.js',
  'js/appearance.js',
  'js/game-settings.js',
  'js/game-ticket.js',
  'js/game-trade.js',
  'js/game-portfolio.js',
  'js/game-life.js',
  'js/game-ranking.js',
  'js/game-start.js',
  'js/game.js',
  'js/install.js',
  'js/version.js',
  'flags/au.svg',
  'flags/be.svg',
  'flags/ca.svg',
  'flags/ch.svg',
  'flags/cn.svg',
  'flags/de.svg',
  'flags/dk.svg',
  'flags/es.svg',
  'flags/fr.svg',
  'flags/gb.svg',
  'flags/hk.svg',
  'flags/in.svg',
  'flags/it.svg',
  'flags/jp.svg',
  'flags/kr.svg',
  'flags/nl.svg',
  'flags/no.svg',
  'flags/sa.svg',
  'flags/se.svg',
  'flags/sg.svg',
  'flags/tw.svg',
  'flags/us.svg',
  'icons/favicon-96.png',
  'icons/icon-180.png',
  'icons/icon-192.png',
  'icons/icon-512.png',
];

// Luc, the local app: not Max's to handle.
function isLucFile(url) {
  return url.startsWith(new URL('luc/', location.href).href);
}

// The address a file is kept under: without its "?v=43", "?profile=9" or "#register".
function keptAddress(url) {
  const { origin, pathname } = new URL(url);
  return origin + pathname;
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(FILES.map((url) => new Request(url, { cache: 'reload' }))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) => Promise.all(names.filter((name) => name.startsWith(CACHE_PREFIX) && name !== CACHE).map((name) => caches.delete(name))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET' || new URL(event.request.url).origin !== location.origin) return;
  if (isLucFile(event.request.url)) return;
  if (event.request.destination === 'font') {
    event.respondWith(caches.match(event.request).then((cached) => cached || fetch(event.request)));
    return;
  }
  event.respondWith(
    // The URL, not the request: a navigation request cannot take the cache option.
    fetch(event.request.url, { cache: 'no-cache', redirect: event.request.mode === 'navigate' ? 'manual' : 'follow' })
      .then((response) => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put(keptAddress(event.request.url), copy));
        }
        return response;
      })
      .catch(() =>
        caches
          .match(keptAddress(event.request.url))
          .then((cached) => cached || (event.request.mode === 'navigate' ? caches.match('./') : undefined))
          .then((cached) => cached || Response.error()),
      ),
  );
});
