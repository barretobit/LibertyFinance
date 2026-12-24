/* ===== The preferences on the settings page (max/js/settings-preferences.js) =====
 *
 * js/preference-choices.js draws the choices, the same as in the game. Here: the cards of the
 * dashboard, which only the profiles have.
 */

const MaxSettingsPreferences = (() => {
  const { CARDS } = MaxPreferences;
  const { showPicked } = MaxPreferenceChoices.fill(document);

  function element(tagName, className, text) {
    const node = document.createElement(tagName);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  const cardList = document.getElementById('card-list');
  const cardStatus = document.getElementById('card-status');

  // Moves a card one place up (-1) or down (1).
  function move(id, step) {
    const cards = [...MaxPreferences.current().cards];
    const from = cards.indexOf(id);
    cards.splice(from, 1);
    cards.splice(from + step, 0, id);
    MaxPreferences.change({ cards });
    cardStatus.textContent = CARDS.find((card) => card.id === id).name + ' is now number ' + (from + step + 1) + '.';
  }

  function toggle(id) {
    const { hiddenCards } = MaxPreferences.current();
    MaxPreferences.change({ hiddenCards: hiddenCards.includes(id) ? hiddenCards.filter((hidden) => hidden !== id) : [...hiddenCards, id] });
  }

  function arrowButton(id, name, step) {
    const node = element('button', 'card-arrow');
    node.type = 'button';
    node.addEventListener('click', () => {
      move(id, step);
      // At the end of the list this arrow is off: the other one takes the focus.
      if (node.disabled) (node.nextElementSibling || node.previousElementSibling).focus();
      else node.focus();
    });
    node.setAttribute('aria-label', 'Move ' + name + (step < 0 ? ' up' : ' down'));
    node.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="' + (step < 0 ? 'M6 15l6-6 6 6' : 'M6 9l6 6 6-6') + '"/></svg>';
    return node;
  }

  const cardRows = new Map(
    CARDS.map(({ id, name }) => {
      const row = element('li', 'card-row');
      const label = element('label', 'form-toggle card-toggle');
      const checkbox = element('input');
      checkbox.type = 'checkbox';
      checkbox.addEventListener('change', () => toggle(id));
      label.append(checkbox, element('span', null, name));
      const arrows = element('span', 'card-arrows');
      const [up, down] = [arrowButton(id, name, -1), arrowButton(id, name, 1)];
      arrows.append(up, down);
      row.append(label, arrows);
      return [id, { row, checkbox, up, down }];
    }),
  );

  function showCards({ cards, hiddenCards }) {
    cards.forEach((id, index) => {
      const { row, checkbox, up, down } = cardRows.get(id);
      if (cardList.children[index] !== row) cardList.insertBefore(row, cardList.children[index] || null);
      row.classList.toggle('is-off', hiddenCards.includes(id));
      checkbox.checked = !hiddenCards.includes(id);
      up.disabled = index === 0;
      down.disabled = index === cards.length - 1;
    });
  }

  MaxPreferences.onChange(showCards);
  showCards(MaxPreferences.current());

  return { showPicked };
})();
