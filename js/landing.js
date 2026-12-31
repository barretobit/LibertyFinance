/* ===== The landing page (index.html) =====
 *
 * Draws the line of wealth behind the first text: it rises to today, the light dot, and goes on as
 * the forecast, dashed and wider the further away it is. It shows no figures, as it is nobody's
 * wealth. Also types the questions Liberty Finance answers, and draws Vaulty's city.
 * For whoever asks their device for less motion all of it stands still.
 *
 * It also counts the visit, with GoatCounter: no cookies, nothing personal. Only this page has it.
 * What happens in the app is counted by the LibertyFinance API.
 */

(() => {
  // Somebody signed in, on the way to the app (the script in the head): not a visit of this page.
  if (document.documentElement.hidden) return;

  // ==================== Visits ====================

  // js/goatcounter.js is GoatCounter's own count.js, unchanged. From here and not from gc.zgo.at: some
  // networks block that address, and no code of another site runs where a session key is kept.
  // It leaves out localhost, so a local preview is not counted.
  const GOATCOUNTER_ADDRESS = 'https://libertyfinance.goatcounter.com/count';

  const counter = document.createElement('script');
  counter.async = true;
  counter.src = 'js/goatcounter.js?v=1';
  counter.dataset.goatcounter = GOATCOUNTER_ADDRESS;
  document.head.append(counter);

  // No install banner of the browser here: the sign in page offers installing with its button.
  window.addEventListener('beforeinstallprompt', (event) => event.preventDefault());

  const calmMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  // ==================== The questions ====================

  // On a small phone a question has one line: 26 letters at most, in every language.
  const QUESTIONS = [
    MaxLanguage.translate('What am I really worth?'),
    MaxLanguage.translate('When can I buy that house?'),
    MaxLanguage.translate('Did I do better this year?'),
    MaxLanguage.translate('Where will I be in a year?'),
  ];
  const TYPING_MILLISECONDS = 48;
  const ERASING_MILLISECONDS = 18;
  const READING_MILLISECONDS = 2600;

  const questionText = document.getElementById('hero-question');
  const pause = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

  // The first question is in the page already.
  async function askQuestions() {
    for (let index = 0; ; index = (index + 1) % QUESTIONS.length) {
      const question = QUESTIONS[index];
      const next = QUESTIONS[(index + 1) % QUESTIONS.length];
      await pause(READING_MILLISECONDS);
      // Less motion was asked for in the meantime: it stops at a whole question.
      if (calmMotion.matches) return;
      for (let length = question.length - 1; length >= 0; length--) {
        questionText.textContent = question.slice(0, length);
        await pause(ERASING_MILLISECONDS);
      }
      for (let length = 1; length <= next.length; length++) {
        questionText.textContent = next.slice(0, length);
        await pause(TYPING_MILLISECONDS);
      }
    }
  }

  askQuestions();

  // ==================== Vaulty's city ====================

  // The buildings from left to right: roof, floor and how far the wick stands out above, as in a
  // market chart. A floor at 260 is on the ground; hollow ones are days the market fell.
  const BUILDINGS = [
    [196, 18], [172, 26], [184, 12, true], [150, 30], [122, 20], [140, 16, true], [104, 34], [128, 14, true],
    [92, 22], [70, 40], [98, 18, true], [112, 12, true], [76, 28], [48, 36], [66, 14, true], [30, 26],
  ];

  function drawCity() {
    const city = document.getElementById('vaulty-city');
    const add = (name, attributes) => {
      const shape = document.createElementNS('http://www.w3.org/2000/svg', name);
      for (const [key, value] of Object.entries(attributes)) shape.setAttribute(key, value);
      city.append(shape);
    };
    BUILDINGS.forEach(([roof, wick, fell], index) => {
      const left = index * 40 + 6;
      add('path', { class: 'wick', d: 'M' + (left + 14) + ' ' + (roof - wick) + 'V' + roof });
      add('rect', { class: fell ? 'building fell' : 'building', x: left, y: roof, width: 28, height: 262 - roof });
      // Lit windows, spread without a pattern, the same on every visit.
      for (let row = 0; roof + 14 + row * 16 < 250; row++) {
        for (let column = 0; column < 2; column++) {
          if ((index * 7 + row * 5 + column * 3 + row * index) % 4 !== 0) continue;
          add('rect', { class: fell ? 'window' : 'window dark', x: left + 6 + column * 11, y: roof + 12 + row * 16, width: 5, height: 7 });
        }
      }
    });
  }

  drawCity();

  // ==================== The line ====================

  const ACCENT = '51, 255, 51';
  // Where today is, from the left (0) to the right (1) of the screen.
  const TODAY = 0.76;
  const STEP = 4;
  const GRID_SIZE = 56;
  const OPENING_MILLISECONDS = 1800;
  // How much of the screen's width passes in a second.
  const SPEED = 0.018;

  const canvas = document.getElementById('hero-line');
  const hero = document.getElementById('hero');
  const doors = hero.querySelector('.doors');
  const context = canvas.getContext('2d');
  if (!context) return;

  let width = 0;
  let height = 0;
  // The part of the screen the line has.
  let top = 0;
  let bottom = 0;
  let startedAt = null;
  let nextFrame = null;

  // Slow at first, then faster and faster, as interest on interest. From 0 to 1.
  const growth = (position) => (Math.exp(3.5 * position) - 1) / (Math.exp(3.5) - 1);

  // The good and the bad months on the way, which move past.
  function swing(position, seconds) {
    const place = position + seconds * SPEED;
    const waves = Math.sin(place * 11) * 0.5 + Math.sin(place * 27 + 1.3) * 0.28 + Math.sin(place * 61 + 4.1) * 0.13;
    return waves * (0.025 + 0.06 * position);
  }

  const wealth = (position, seconds) => 0.04 + growth(position) * 0.86 + swing(position, seconds);
  const heightOf = (value) => bottom - value * (bottom - top);

  function measure() {
    const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
    width = canvas.clientWidth;
    height = canvas.clientHeight;
    canvas.width = Math.round(width * pixelRatio);
    canvas.height = Math.round(height * pixelRatio);
    context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    const isUpright = window.matchMedia('(orientation: portrait)').matches;
    top = isUpright ? doors.getBoundingClientRect().bottom - hero.getBoundingClientRect().top + 24 : height * 0.12;
    bottom = height * (isUpright ? 0.96 : 0.93);
  }

  function drawGrid(seconds) {
    const moved = (seconds * SPEED * width) % GRID_SIZE;
    context.beginPath();
    for (let x = GRID_SIZE - moved; x < width; x += GRID_SIZE) {
      context.moveTo(x, 0);
      context.lineTo(x, height);
    }
    for (let y = height % GRID_SIZE; y < height; y += GRID_SIZE) {
      context.moveTo(0, y);
      context.lineTo(width, y);
    }
    context.lineWidth = 1;
    context.strokeStyle = 'rgba(' + ACCENT + ', 0.05)';
    context.stroke();
  }

  function drawPast(seconds, shownPart) {
    const end = TODAY * shownPart;
    const endX = end * width;
    const line = new Path2D();
    line.moveTo(0, heightOf(wealth(0, seconds)));
    for (let x = STEP; x < endX; x += STEP) line.lineTo(x, heightOf(wealth(x / width, seconds)));
    const endY = heightOf(wealth(end, seconds));
    line.lineTo(endX, endY);

    const area = new Path2D(line);
    area.lineTo(endX, height);
    area.lineTo(0, height);
    const light = context.createLinearGradient(0, top, 0, height);
    light.addColorStop(0, 'rgba(' + ACCENT + ', 0.2)');
    light.addColorStop(1, 'rgba(' + ACCENT + ', 0)');
    context.fillStyle = light;
    context.fill(area);

    // The glow is wide, faint lines under the bright one: a blur would be slow on a phone.
    context.lineJoin = 'round';
    for (const [lineWidth, strength] of [[14, 0.07], [7, 0.14], [2.5, 1]]) {
      context.lineWidth = lineWidth;
      context.strokeStyle = 'rgba(' + ACCENT + ', ' + strength + ')';
      context.stroke(line);
    }
    return { x: endX, y: endY };
  }

  function drawForecast(seconds, strength) {
    const now = wealth(TODAY, seconds);
    const valueAt = (position, side) => now + (growth(position) - growth(TODAY)) * 0.86 + side * 0.9 * (position - TODAY);
    const pathOf = (side) => {
      const path = new Path2D();
      path.moveTo(TODAY * width, heightOf(now));
      for (let x = TODAY * width + STEP; x <= width + STEP; x += STEP) path.lineTo(x, heightOf(valueAt(x / width, side)));
      return path;
    };

    const fan = pathOf(1);
    for (let x = width + STEP; x >= TODAY * width; x -= STEP) fan.lineTo(x, heightOf(valueAt(x / width, -1)));
    context.fillStyle = 'rgba(' + ACCENT + ', ' + 0.07 * strength + ')';
    context.fill(fan);

    context.lineWidth = 2;
    context.setLineDash([3, 8]);
    context.strokeStyle = 'rgba(' + ACCENT + ', ' + 0.75 * strength + ')';
    context.stroke(pathOf(0));
    context.setLineDash([]);
  }

  function drawToday({ x, y }, seconds) {
    const beat = (seconds % 2.4) / 2.4;
    context.beginPath();
    context.arc(x, y, 6 + beat * 26, 0, Math.PI * 2);
    context.lineWidth = 1.5;
    context.strokeStyle = 'rgba(' + ACCENT + ', ' + 0.6 * (1 - beat) + ')';
    context.stroke();
    context.beginPath();
    context.arc(x, y, 5, 0, Math.PI * 2);
    context.fillStyle = '#f2fff2';
    context.fill();
  }

  // shownPart: how much of the line is there already while the page opens, from 0 to 1.
  function draw(seconds, shownPart) {
    context.clearRect(0, 0, width, height);
    drawGrid(seconds);
    const today = drawPast(seconds, shownPart);
    if (shownPart === 1) drawForecast(seconds, Math.min(1, Math.max(0, seconds - OPENING_MILLISECONDS / 1000)));
    drawToday(today, seconds);
  }

  function drawStill() {
    draw(4, 1);
  }

  function drawFrame(now) {
    if (startedAt === null) startedAt = now;
    const elapsed = now - startedAt;
    const opened = Math.min(1, elapsed / OPENING_MILLISECONDS);
    // Scrolled past it, nothing needs drawing.
    if (window.scrollY < height) draw(elapsed / 1000, 1 - (1 - opened) ** 3);
    nextFrame = requestAnimationFrame(drawFrame);
  }

  function start() {
    if (nextFrame !== null) cancelAnimationFrame(nextFrame);
    nextFrame = null;
    measure();
    if (calmMotion.matches) drawStill();
    else nextFrame = requestAnimationFrame(drawFrame);
  }

  // Also when a font arrives and moves the text.
  new ResizeObserver(start).observe(hero);
  calmMotion.addEventListener('change', start);
  start();
})();
