// The moving buttons of Max's home page: max/js/home-buttons.js and max/css/home-buttons.css
const fs = require('fs');
const path = require('path');
const { loadScripts, assertNear, test, assert } = require('./helpers');

const { MaxHomeButtons } = loadScripts(['max/js/home-buttons.js'], ['MaxHomeButtons']);
const { priceAt, priceSteps, CHART_WIDTH, CHART_HEIGHT } = MaxHomeButtons;

function read(relativePath) {
  return fs.readFileSync(path.join(__dirname, '..', relativePath), 'utf8');
}

function pixelsOf(step) {
  return Number(step.transform.match(/^translateY\((-?[\d.]+)px\)$/)[1]);
}

test('the market in the game button goes round without a jump', () => {
  for (let left = 0; left < CHART_WIDTH; left += 9) assertNear(priceAt(left + CHART_WIDTH), priceAt(left), 'price at ' + left);
});

test('PLAY follows the end of the chart, however wide the button is, and ends a round where it started', () => {
  for (const chartWidth of [224, 279, 416, 498]) {
    const steps = priceSteps(chartWidth).map(pixelsOf);
    assert.strictEqual(steps[0], steps.at(-1));
    steps.forEach((pixels, index) => {
      const expected = priceAt(chartWidth + (index / (steps.length - 1)) * CHART_WIDTH);
      assert.ok(Math.abs(pixels - expected) < 0.01, 'step ' + index + ' at ' + chartWidth + 'px');
    });
  }
});

test('PLAY, 24px high, never leaves the button', () => {
  assert.ok(read('max/css/home-buttons.css').includes('height: ' + CHART_HEIGHT + 'px;'), 'the chart and the button have the same height');
  for (const pixels of priceSteps(416).map(pixelsOf)) assert.ok(pixels > 13 && pixels < CHART_HEIGHT - 13, pixels + 'px from the top');
});

test('the game button leads to the game and says what it is without its drawing', () => {
  const button = read('max/home.html').match(/<a class="game-button"[\s\S]*?<\/a>/)[0];
  assert.ok(button.includes('href="game.html"'));
  assert.match(button, /VAULTY[\s\S]*Real markets &middot; play money/);
});

test('everything that moves on the home page stands still when the device asks for less motion', () => {
  const styles = read('max/css/home-buttons.css');
  const still = styles.slice(styles.indexOf('@media (prefers-reduced-motion: reduce)'));
  const moving = [...styles.matchAll(/^([^\s@}/][^{}]*?)\s*\{[^}]*\banimation:/gm)].map((match) => match[1]);
  assert.ok(moving.length >= 5, 'expected to find what moves');
  for (const selector of moving) assert.ok(still.includes(selector.split(' svg')[0]), selector + ' goes on moving');
});
