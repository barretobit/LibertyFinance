// Max install offer (max/js/install.js): phones and tablets only, on the sign in page only.
const { loadScripts, test, assert } = require('./helpers');

const ANDROID_PHONE = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
const ANDROID_TABLET = 'Mozilla/5.0 (Linux; Android 14; SM-X710) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15';
const WINDOWS = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function fakeElement(hidden) {
  return {
    hidden,
    listeners: {},
    addEventListener(type, handler) {
      this.listeners[type] = handler;
    },
  };
}

// Runs install.js on a fake page. The sign in page has the install button and the iPhone
// tip; home and dashboard have only the change app link.
function openPage({ userAgent, platform = 'Win32', maxTouchPoints = 0, signInPage = true, installedApp = false }) {
  const elements = { 'change-app-link': fakeElement(false) };
  if (signInPage) {
    elements['install-button'] = fakeElement(true);
    elements['ios-install-hint'] = fakeElement(true);
    elements['ios-install-dismiss'] = fakeElement(false);
  }
  const windowListeners = {};
  const window = {
    addEventListener: (type, handler) => {
      windowListeners[type] = handler;
    },
    matchMedia: () => ({ matches: installedApp }),
  };
  const navigator = { userAgent, platform, maxTouchPoints, standalone: installedApp };
  const storage = {};
  const localStorage = { getItem: (key) => storage[key] ?? null, setItem: (key, value) => (storage[key] = String(value)) };
  const document = { getElementById: (id) => elements[id] || null };
  loadScripts(['max/js/install.js'], [], { window, document, navigator, localStorage });
  return { elements, windowListeners, storage };
}

function installEvent() {
  return {
    prevented: false,
    prompted: false,
    preventDefault() {
      this.prevented = true;
    },
    async prompt() {
      this.prompted = true;
    },
  };
}

test('an Android phone on the sign in page: INSTALL APP shows when the browser can install', async () => {
  const page = openPage({ userAgent: ANDROID_PHONE });
  assert.strictEqual(page.elements['install-button'].hidden, true, 'hidden until the browser offers');
  const event = installEvent();
  page.windowListeners.beforeinstallprompt(event);
  assert.strictEqual(event.prevented, true, 'no browser banner');
  assert.strictEqual(page.elements['install-button'].hidden, false);
  await page.elements['install-button'].listeners.click();
  assert.strictEqual(event.prompted, true, 'the button opens the install dialog');
  assert.strictEqual(page.elements['install-button'].hidden, true);
});

test('an Android tablet counts as a phone', () => {
  const page = openPage({ userAgent: ANDROID_TABLET });
  page.windowListeners.beforeinstallprompt(installEvent());
  assert.strictEqual(page.elements['install-button'].hidden, false);
});

test('a computer never shows INSTALL APP nor the iPhone tip', () => {
  for (const computer of [{ userAgent: WINDOWS }, { userAgent: WINDOWS, maxTouchPoints: 10 }, { userAgent: MAC, platform: 'MacIntel' }]) {
    const page = openPage(computer);
    assert.strictEqual(page.windowListeners.beforeinstallprompt, undefined, 'the install offer is left to the browser menu');
    assert.strictEqual(page.elements['install-button'].hidden, true);
    assert.strictEqual(page.elements['ios-install-hint'].hidden, true);
  }
});

test('an iPhone, or an iPad presenting itself as a Mac, gets the Add to Home Screen tip', () => {
  assert.strictEqual(openPage({ userAgent: IPHONE, platform: 'iPhone', maxTouchPoints: 5 }).elements['ios-install-hint'].hidden, false);
  const ipad = openPage({ userAgent: MAC, platform: 'MacIntel', maxTouchPoints: 5 });
  assert.strictEqual(ipad.elements['ios-install-hint'].hidden, false);
  ipad.elements['ios-install-dismiss'].listeners.click();
  assert.strictEqual(ipad.elements['ios-install-hint'].hidden, true);
  assert.strictEqual(ipad.storage['liberty-finance-max-ios-tip-hidden'], 'true', 'dismissed for good');
});

test('home and dashboard on a phone: no offer, no browser banner, no errors', () => {
  const page = openPage({ userAgent: ANDROID_PHONE, signInPage: false });
  const event = installEvent();
  page.windowListeners.beforeinstallprompt(event);
  page.windowListeners.appinstalled();
  assert.strictEqual(event.prevented, true);
  assert.strictEqual(page.elements['change-app-link'].hidden, false);
});

test('the installed app shows Max only: no change app link, no tip', () => {
  const page = openPage({ userAgent: IPHONE, platform: 'iPhone', maxTouchPoints: 5, installedApp: true });
  assert.strictEqual(page.elements['change-app-link'].hidden, true);
  assert.strictEqual(page.elements['ios-install-hint'].hidden, true);
});
