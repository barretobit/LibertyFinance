/* ===== Max management view (js/mgmt-view.js) =====
 *
 * What the status tab (js/status.js) and the Randata tab (js/randata.js) draw the same way: the answer
 * in one word with its reasons, a name and its value on a line, messages, and when something was.
 * Times are the user's own. Text from an API is written with textContent only.
 */

const MaxManagementView = (() => {
  const TITLES = { good: 'All Good', attention: 'Needs a Look', problem: 'Problem' };
  const DAY_MS = 86400000;

  const byId = (id) => document.getElementById(id);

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
    return MaxFormat.number(value, { maximumFractionDigits: 1 });
  }

  function countText(count, one, many) {
    return numberText(count) + ' ' + (count === 1 ? one : many);
  }

  function drawFacts(listId, facts) {
    const rows = facts.map(([name, value]) => {
      const row = element('div', 'status-fact');
      row.append(element('dt', '', name), element('dd', '', value));
      return row;
    });
    byId(listId).replaceChildren(...rows);
  }

  // `name` is the tab's: its ids start with it.
  function drawVerdict(name, { level, reasons }, checked) {
    byId(name + '-verdict').dataset.level = level;
    byId(name + '-title').textContent = TITLES[level];
    byId(name + '-reasons').replaceChildren(
      ...reasons.map((reason) => {
        const item = element('li', '', reason.text);
        item.dataset.level = reason.level;
        return item;
      }),
    );
    byId(name + '-checked').textContent = checked + ' at ' + clockOf(Date.now());
  }

  // level: 'problem' for red, else none. details: long text, shown when it is opened.
  function message({ title, text, level, details }) {
    const item = element('li', 'status-message');
    if (level) item.dataset.level = level;
    item.append(element('span', 'status-message-title', title));
    if (text) item.append(element('span', 'status-message-text', text));
    if (details) {
      const box = element('details', 'status-details');
      box.append(element('summary', '', 'Details'), element('pre', '', details));
      item.append(box);
    }
    return item;
  }

  // Under the list, the element with `-empty` after its id says that there is nothing.
  function drawList(listId, items) {
    byId(listId).replaceChildren(...items);
    byId(listId + '-empty').hidden = items.length > 0;
  }

  return { byId, element, dayOf, clockOf, momentOf, numberText, countText, drawFacts, drawVerdict, message, drawList };
})();
