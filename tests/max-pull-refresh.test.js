// Max pull to refresh (max/js/pull-refresh.js): the installed app only, from the top of the
// page, far enough down, and not while the page is busy.
const { loadScripts, test, assert } = require('./helpers');

function fakeElement() {
  const classes = new Set();
  const properties = {};
  return {
    children: [],
    attributes: {},
    style: { setProperty: (name, value) => (properties[name] = value), properties },
    classList: {
      add: (name) => classes.add(name),
      remove: (name) => classes.delete(name),
      toggle: (name, on) => (on ? classes.add(name) : classes.delete(name)),
      contains: (name) => classes.has(name),
    },
    setAttribute(name, value) {
      this.attributes[name] = value;
    },
    append(...nodes) {
      this.children.push(...nodes);
    },
  };
}

// Runs pull-refresh.js on a fake page and turns it on. refresh resolves when the test says so.
function openPage({ installedApp = true, busy = false } = {}) {
  const listeners = {};
  const body = fakeElement();
  const document = {
    body,
    createElement: () => fakeElement(),
    addEventListener: (type, handler) => (listeners[type] = handler),
  };
  const window = { scrollY: 0, matchMedia: () => ({ matches: installedApp }) };
  const navigator = { standalone: installedApp };
  const { MaxPullRefresh } = loadScripts(['max/js/pull-refresh.js'], ['MaxPullRefresh'], { window, document, navigator });

  const page = { window, refreshes: 0, busy, finishRefresh: null };
  MaxPullRefresh.enable({
    refresh: () => {
      page.refreshes++;
      return new Promise((resolve) => (page.finishRefresh = resolve));
    },
    isBusy: () => page.busy,
  });
  page.indicator = body.children[0];

  // A finger at (x, y): touchstart, then each move, then touchend. Returns whether any move
  // stopped the page from scrolling.
  page.drag = (points) => {
    const touchEvent = ([y, x = 180]) => ({
      touches: [{ clientX: x, clientY: y }],
      cancelable: true,
      prevented: false,
      preventDefault() {
        this.prevented = true;
      },
    });
    listeners.touchstart(touchEvent(points[0]));
    const moves = points.slice(1).map(touchEvent);
    moves.forEach((event) => listeners.touchmove(event));
    page.ended = listeners.touchend();
    return moves.some((event) => event.prevented);
  };
  page.hasClass = (name) => page.indicator.classList.contains(name);
  return page;
}

test('the installed app: a pull far enough down refreshes, with the badge spinning until it is done', async () => {
  const page = openPage();
  assert.strictEqual(page.indicator.attributes['aria-hidden'], 'true', 'the badge is hidden from screen readers');
  const stoppedScrolling = page.drag([[200], [260], [320], [400]]);
  assert.ok(stoppedScrolling, 'the page stays still while pulled');
  assert.strictEqual(page.refreshes, 1);
  assert.ok(page.hasClass('pull-refresh-loading'), 'spins while loading');

  page.drag([[200], [300], [400]]);
  assert.strictEqual(page.refreshes, 1, 'no second refresh while one runs');

  page.finishRefresh();
  await page.ended;
  await new Promise((resolve) => setImmediate(resolve));
  assert.ok(!page.hasClass('pull-refresh-loading') && !page.hasClass('pull-refresh-active'), 'hidden once loaded');
});

test('a short pull, an upward or sideways swipe, or a scrolled page does not refresh', () => {
  const page = openPage();
  page.drag([[200], [230], [260], [300]]);
  assert.strictEqual(page.refreshes, 0, 'short pull');
  assert.ok(!page.hasClass('pull-refresh-active'), 'the badge slides back');

  assert.strictEqual(page.drag([[400], [380], [300]]), false, 'upward: the page scrolls');
  assert.strictEqual(page.drag([[200, 100], [205, 140], [400, 200]]), false, 'sideways: not a pull');

  page.window.scrollY = 300;
  assert.strictEqual(page.drag([[200], [300], [400], [500]]), false, 'scrolled: the page scrolls');
  assert.strictEqual(page.refreshes, 0);
});

test('a browser tab keeps its own pull to refresh', () => {
  const page = openPage({ installedApp: false });
  assert.strictEqual(page.drag([[200], [300], [400], [500]]), false, 'the browser handles the pull');
  assert.strictEqual(page.refreshes, 0);
});

test('a busy page (loading, or saving a profile) does not refresh', () => {
  const page = openPage({ busy: true });
  page.drag([[200], [300], [400], [500]]);
  assert.strictEqual(page.refreshes, 0);
});
