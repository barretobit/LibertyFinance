/* ===== Which cards the dashboard has, and where (max/js/dashboard-cards.js) =====
 *
 * The cards picked in the settings (js/preferences.js), in their order, below net worth. On a
 * computer (css/app.css) a card takes half of the page or all of it; arrange() sees to it that no
 * half is left empty. A phone has one column: only the order counts there.
 */

const MaxDashboardCards = (() => {
  const WIDE = new Set(['goals', 'update', 'trend', 'forecast']);

  // cards: the ids in their order; isShown(id): whether the card is on the page. Answers a place
  // per card shown: { id, isWide, isBeside }. isBeside: in the same row as net worth, which only
  // the summary can be, when it comes first.
  function arrange(cards, isShown) {
    const places = cards.filter(isShown).map((id, index) => ({ id, isWide: WIDE.has(id), isBeside: index === 0 && id === 'summary' }));
    // The first half of a row that waits for its second one.
    let waiting = null;
    for (const place of places) {
      if (place.isBeside) continue;
      if (!place.isWide) waiting = waiting ? null : place;
      else if (waiting) {
        waiting.isWide = true;
        waiting = null;
      }
    }
    if (waiting) waiting.isWide = true;
    return places;
  }

  // content: the element with the cards (data-card="summary" …). A card without anything to show
  // has data-empty; the others show unless the preferences leave them out.
  function layOut(content, preferences) {
    const cardOf = (id) => content.querySelector('[data-card="' + id + '"]');
    const isShown = (id) => !preferences.hiddenCards.includes(id) && !('empty' in cardOf(id).dataset);
    preferences.cards.forEach((id) => {
      cardOf(id).hidden = !isShown(id);
    });
    // Moved, not only shown in another order: the keyboard and screen readers follow it too. Only
    // when the order changed, as a card that is moved loses its focus and where it was scrolled to.
    const order = ['wealth', ...preferences.cards, 'notes'].map(cardOf);
    if (order.some((card, index) => content.children[index] !== card)) content.append(...order);

    const places = arrange(preferences.cards, isShown);
    places.forEach(({ id, isWide, isBeside }) => {
      const card = cardOf(id);
      card.classList.toggle('is-wide', isWide);
      card.classList.toggle('is-beside', isBeside);
    });
    const wealth = cardOf('wealth');
    const isBeside = places.length > 0 && places[0].isBeside;
    wealth.classList.toggle('is-beside', isBeside);
    wealth.classList.toggle('is-wide', !isBeside);
  }

  return { arrange, layOut };
})();
