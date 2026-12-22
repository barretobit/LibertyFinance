/* ===== Max: the assets of an account (max/js/asset-panel.js) =====
 *
 * What ASSETS opens under a Real Estate or Tangible Asset account on the portfolios page:
 *   - the assets, those still owned first, each with the user's share of its value today. Tap one
 *     to open it (one at a time; the only one opens by itself): its full value, mortgage, price
 *     and yearly change, its history, and its buttons.
 *   - + VALUE and + MORTGAGE record a dated amount; tap one in the history to change or delete it.
 *   - SELL records the sale (the asset is worth nothing in the account from that day on);
 *     EDIT SALE changes it or takes it back.
 *   - EDIT opens the asset's form, which also deletes it with its history. + ADD beside ASSETS
 *     opens the same form for a new one. The forms open above the list.
 * The rules: MaxAssets (js/assets.js). Server calls go through ApiClient, form messages through
 * MaxForms. Text that comes from the user or the server is written with textContent only.
 *
 * MaxAssetPanel.create(page) wires the markup of portfolios.html; js/portfolios.js holds the
 * profile's data and draws the page. `page` gives it:
 *   data(), profileId(); isChanging(), setChanging(flag): a save is running, on the whole page;
 *   apply(changes): puts new lists into the data and draws the page; render(): draws the page;
 *   closeOtherForms(); goToSignIn().
 */

const MaxAssetPanel = (() => {
  const CURRENCIES = ['CHF', 'EUR', 'USD', 'GBP', 'JPY'];
  const AMOUNT_DECIMALS = 4;
  const PERCENT_DECIMALS = 4;
  // An asset's history shows this many at first, and as many more at each SHOW MORE.
  const ENTRIES_SHOWN = 10;
  const ANNOUNCEMENT_SECONDS = 4;

  function create(page) {
    const { localToday, money, percent, dayLabel } = MaxFormat;
    const { clearErrors, showErrors, clearFieldErrorOnInput, setBusy, parseNumber } = MaxForms;
    const withoutCents = { cents: false };

    const panel = document.getElementById('assets-panel');
    const status = document.getElementById('assets-status');
    const list = document.getElementById('asset-list');
    const empty = document.getElementById('assets-empty');
    const assetForm = document.getElementById('asset-form');
    const entryForm = document.getElementById('asset-entry-form');
    const mortgageField = document.getElementById('asset-mortgage-field');
    const percentField = document.getElementById('asset-yearly-percent-field');
    const valueToday = document.getElementById('asset-value-today');

    let account = null;
    // The asset opened in the list, or null; how much of its history shows.
    let openAssetId = null;
    let entriesShown = ENTRIES_SHOWN;
    // The asset form: open or not, and the asset it changes (null: a new one).
    let assetFormOpen = false;
    let editingAsset = null;
    // The value, mortgage or sale form: null (closed) or { assetId, kind, existing }, existing the
    // history entry it changes (or the sale, { date, amount }), null for a new one.
    let entry = null;
    let announcementTimer = null;

    // ==================== Helpers ====================

    function element(tagName, className, text) {
      const node = document.createElement(tagName);
      if (className) node.className = className;
      if (text !== undefined) node.textContent = text;
      return node;
    }

    function button(className, text, onClick) {
      const node = element('button', className, text);
      node.type = 'button';
      node.addEventListener('click', () => {
        if (!page.isChanging()) onClick();
      });
      return node;
    }

    function numberText(value) {
      return value == null ? '' : String(value);
    }

    function day(date) {
      return dayLabel(date, localToday());
    }

    function assetOf(assetId) {
      return page.data().assets.find((asset) => asset.id === assetId) || null;
    }

    function entriesOf(assetId) {
      return MaxAssets.entriesOf(page.data().assetHistory, assetId);
    }

    function announce(message) {
      clearTimeout(announcementTimer);
      status.textContent = message;
      announcementTimer = setTimeout(() => {
        status.textContent = '';
      }, ANNOUNCEMENT_SECONDS * 1000);
    }

    function refuse(form, fieldErrors) {
      showErrors(form, { message: 'Please check the highlighted fields.', fieldErrors });
      form.elements.namedItem(Object.keys(fieldErrors)[0]).focus();
    }

    // ==================== The list ====================

    // Draws the panel for the account whose assets are open.
    function draw(openAccount) {
      account = openAccount;
      const today = localToday();
      const assets = MaxAssets.ofAccount(page.data().assets, account.id, today);
      if (assets.length === 1 && openAssetId === null) openAssetId = assets[0].id;
      list.setAttribute('aria-label', 'Assets of ' + account.name);
      list.replaceChildren(...assets.map((asset) => assetItem(asset, today)));
      empty.hidden = assets.length > 0 || assetFormOpen;
      assetForm.hidden = !assetFormOpen;
      entryForm.hidden = !entry;
    }

    function assetItem(asset, today) {
      const entries = entriesOf(asset.id);
      const isSold = MaxAssets.isSold(asset, today);
      const worth = MaxAssets.worth(asset, entries, today);
      const isOpen = asset.id === openAssetId;

      const item = element('li', 'asset-item');
      const row = button('money-row', undefined, () => {
        // 0: closed by hand, so the only asset does not open again by itself.
        openAssetId = isOpen ? 0 : asset.id;
        entriesShown = ENTRIES_SHOWN;
        page.render();
        const drawnAgain = list.querySelector('[data-asset="' + asset.id + '"]');
        if (drawnAgain) drawnAgain.focus({ preventScroll: true });
      });
      row.dataset.asset = String(asset.id);
      row.setAttribute('aria-expanded', String(isOpen));
      const text = element('span', 'money-row-text');
      const meta = isSold ? 'SOLD ' + day(asset.saleDate).toUpperCase() : [asset.ownershipPercent < 100 ? percent(asset.ownershipPercent) + ' YOURS' : '', 'BOUGHT ' + day(asset.purchaseDate).toUpperCase()].filter(Boolean).join(' · ');
      text.append(element('span', 'money-row-name', asset.name), element('span', 'money-row-meta', meta));
      row.append(text, element('span', 'money-row-amount' + (isSold ? ' asset-sold' : ''), money(isSold ? asset.saleValue : worth.ownedValue, asset.currency, withoutCents)));
      item.append(row);
      if (isOpen) item.append(assetDetails(asset, entries, worth, isSold));
      return item;
    }

    function assetDetails(asset, entries, worth, isSold) {
      const details = element('div', 'asset-details');
      const takesMortgage = MaxAssets.takesMortgage(account, asset, entries);
      const change = MaxAssets.yearlyChange(asset.depreciationPercent);

      const figures = element('dl', 'dashboard-figures');
      const figure = (label, value) => {
        const group = element('div', 'dashboard-figure');
        group.append(element('dt', '', label), element('dd', '', value));
        figures.append(group);
      };
      if (!isSold) {
        figure('FULL VALUE', money(worth.fullValue, asset.currency, withoutCents));
        if (takesMortgage) figure('MORTGAGE', money(worth.mortgage, asset.currency, withoutCents));
        figure('YOURS (' + percent(asset.ownershipPercent) + ')', money(worth.ownedValue, asset.currency, withoutCents));
      }
      figure('PRICE ' + day(asset.purchaseDate).toUpperCase(), money(asset.purchaseValue, asset.currency, withoutCents));
      if (isSold) figure('SOLD ' + day(asset.saleDate).toUpperCase(), money(asset.saleValue, asset.currency, withoutCents));
      else if (change.choice !== 'same') figure('EACH YEAR', (change.choice === 'loses' ? '-' : '+') + percent(change.percent));

      const actions = element('div', 'asset-actions');
      const add = (text, name, onClick) => {
        const action = button('footer-action', text, onClick);
        action.setAttribute('aria-label', name + ': ' + asset.name);
        actions.append(action);
      };
      if (!isSold) {
        add('+ VALUE', 'New value', () => openEntryForm(asset, 'value', null));
        if (takesMortgage) add('+ MORTGAGE', 'New mortgage', () => openEntryForm(asset, 'mortgage', null));
      }
      if (asset.saleDate) add('EDIT SALE', 'Edit the sale', () => openEntryForm(asset, 'sale', { date: asset.saleDate, amount: asset.saleValue }));
      else add('SELL', 'Sell', () => openEntryForm(asset, 'sale', null));
      add('EDIT', 'Edit the asset', () => openAssetForm(asset));
      details.append(figures, actions);

      if (entries.length) {
        const rows = element('ul', 'money-rows');
        rows.setAttribute('aria-label', 'History of ' + asset.name);
        rows.append(...entries.slice(0, entriesShown).map((existing) => entryRow(asset, existing)));
        details.append(element('h4', 'dashboard-label asset-history-title', 'HISTORY'), rows);
        const hiddenCount = entries.length - entriesShown;
        if (hiddenCount > 0) {
          details.append(
            button('footer-action money-copy', 'SHOW MORE (' + hiddenCount.toLocaleString('en-GB') + ')', () => {
              entriesShown += ENTRIES_SHOWN;
              page.render();
            }),
          );
        }
      }
      return details;
    }

    // A dated value or mortgage: a button that opens it in the form.
    function entryRow(asset, existing) {
      const item = element('li');
      const row = button('money-row', undefined, () => openEntryForm(asset, existing.kind, existing));
      row.setAttribute('aria-controls', entryForm.id);
      row.setAttribute('aria-expanded', String(Boolean(entry && entry.existing && entry.kind !== 'sale' && entry.existing.id === existing.id)));
      const text = element('span', 'money-row-text');
      text.append(element('span', 'money-row-name', MaxAssets.ENTRY_NAMES[existing.kind]), element('span', 'money-row-meta', day(existing.date).toUpperCase()));
      row.append(text, element('span', 'money-row-amount', money(existing.amount, asset.currency)));
      item.append(row);
      return item;
    }

    // ==================== The asset form ====================

    // asset: the one to change (as the API sent it), or null for a new one. The panel is drawn.
    function openAssetForm(asset) {
      page.closeOtherForms();
      closeForms();
      assetFormOpen = true;
      editingAsset = asset || null;
      clearErrors(assetForm);
      const fields = assetForm.elements;
      const isRealEstate = account.type === 'Real Estate';
      assetForm.querySelector('.profile-form-title').textContent = asset ? 'EDIT ASSET' : 'NEW ASSET';
      assetForm.querySelector('[type="submit"]').textContent = asset ? 'SAVE' : 'ADD';
      assetForm.querySelector('[data-delete]').hidden = !asset;

      fields.namedItem('name').value = asset ? asset.name : '';
      fields.namedItem('name').placeholder = isRealEstate ? 'e.g. Flat in Zurich' : 'e.g. Car';
      const currency = asset ? asset.currency : account.currency;
      // A currency outside the list (stored by Luc, for example) is offered too, so it stays.
      const currencies = CURRENCIES.includes(currency) ? CURRENCIES : [...CURRENCIES, currency];
      fields.namedItem('currency').replaceChildren(...currencies.map((code) => new Option(code, code)));
      fields.namedItem('currency').value = currency;
      fields.namedItem('purchasedate').max = localToday();
      fields.namedItem('purchasedate').value = asset ? asset.purchaseDate : localToday();
      fields.namedItem('purchasevalue').value = asset ? numberText(asset.purchaseValue) : '';
      fields.namedItem('mortgage').value = asset ? numberText(asset.mortgageAtPurchase) : '';
      mortgageField.hidden = !MaxAssets.takesMortgage(account, asset);
      const change = asset ? MaxAssets.yearlyChange(asset.depreciationPercent) : { choice: isRealEstate ? 'same' : 'loses', percent: 0 };
      fields.namedItem('yearlychange').value = change.choice;
      fields.namedItem('yearlypercent').value = change.percent ? String(change.percent) : '';
      fields.namedItem('ownership').value = asset ? String(asset.ownershipPercent) : '100';
      updateAssetFields();

      page.render();
      assetForm.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      // A new one: straight to typing. A change: no keyboard popping up over the form.
      if (!asset) fields.namedItem('name').focus({ preventScroll: true });
    }

    // The asset the fields make, or { fieldErrors }.
    function assetFromForm() {
      const fields = assetForm.elements;
      const text = (name) => fields.namedItem(name).value;
      const input = {
        name: text('name').trim(),
        currency: text('currency'),
        purchaseDate: text('purchasedate'),
        purchaseValue: parseNumber(text('purchasevalue'), AMOUNT_DECIMALS),
        mortgage: parseNumber(text('mortgage'), AMOUNT_DECIMALS),
        yearlyChange: text('yearlychange'),
        yearlyPercent: parseNumber(text('yearlypercent').replace('%', ''), PERCENT_DECIMALS),
        ownership: parseNumber(text('ownership').replace('%', ''), PERCENT_DECIMALS),
      };
      return MaxAssets.build(account, input, { existing: editingAsset, entries: editingAsset ? entriesOf(editingAsset.id) : [], today: localToday(), day });
    }

    // The percent only when the value changes, and what the asset would add to the account today.
    function updateAssetFields() {
      percentField.hidden = assetForm.elements.namedItem('yearlychange').value === 'same';
      const { asset } = assetFromForm();
      const isWorthSomething = Boolean(asset) && !MaxAssets.isSold(asset, localToday());
      if (isWorthSomething) {
        const id = editingAsset ? editingAsset.id : 0;
        const { ownedValue } = MaxAssets.worth({ ...asset, id }, entriesOf(id), localToday());
        valueToday.textContent = 'YOURS TODAY ' + money(ownedValue, asset.currency, withoutCents);
      }
      valueToday.hidden = !isWorthSomething;
    }

    async function saveAsset() {
      if (page.isChanging()) return;
      clearErrors(assetForm);
      const { asset, fieldErrors } = assetFromForm();
      if (fieldErrors) return refuse(assetForm, fieldErrors);
      const changed = editingAsset;
      await submitting(assetForm, async () => {
        const saved = changed ? await ApiClient.updateAsset(page.profileId(), changed.id, asset) : await ApiClient.createAsset(page.profileId(), asset);
        openAssetId = saved.id;
        entriesShown = ENTRIES_SHOWN;
        closeForms();
        page.apply({ assets: [...page.data().assets.filter((existing) => existing.id !== saved.id), saved] });
        announce((changed ? 'Saved: ' : 'Added: ') + saved.name + '.');
      });
    }

    async function deleteAsset() {
      const asset = editingAsset;
      if (page.isChanging() || !asset) return;
      const withHistory = entriesOf(asset.id).length ? ' with its history' : '';
      if (!confirm('Delete "' + asset.name + '"' + withHistory + '?\n\nThis cannot be undone. If you sold it, use SELL instead: it keeps the past values.')) return;
      await deleting(assetForm, async () => {
        await ignoringMissing(ApiClient.deleteAsset(page.profileId(), asset.id));
        openAssetId = null;
        closeForms();
        const { assets, assetHistory } = page.data();
        page.apply({ assets: assets.filter((existing) => existing.id !== asset.id), assetHistory: assetHistory.filter((existing) => existing.assetId !== asset.id) });
        announce('Deleted: ' + asset.name + '.');
      });
    }

    // ==================== The form of a value, a mortgage or a sale ====================

    const ENTRY_HINTS = {
      value: 'What the whole asset (100%) is worth that day, before any mortgage. It counts from that day on, and any yearly change goes on from it.',
      mortgage: 'The whole mortgage still owed that day. It counts from that day on.',
      sale: 'The whole price (100%). From that day on the asset is worth nothing here: add what you received as a deposit to the account it went to.',
    };

    function openEntryForm(asset, kind, existing) {
      page.closeOtherForms();
      closeForms();
      entry = { assetId: asset.id, kind, existing };
      clearErrors(entryForm);
      const fields = entryForm.elements;
      entryForm.querySelector('.profile-form-title').textContent = (existing ? 'EDIT ' : 'NEW ') + MaxAssets.ENTRY_NAMES[kind] + ' · ' + asset.name.toUpperCase();
      entryForm.querySelector('[type="submit"]').textContent = existing ? 'SAVE' : kind === 'sale' ? 'SELL' : 'ADD';
      const deleteButton = entryForm.querySelector('[data-delete]');
      deleteButton.hidden = !existing;
      deleteButton.textContent = kind === 'sale' ? 'NOT SOLD: TAKE THE SALE BACK' : 'DELETE ' + MaxAssets.ENTRY_NAMES[kind];
      document.getElementById('asset-entry-amount-label').textContent = (kind === 'sale' ? 'PRICE' : MaxAssets.ENTRY_NAMES[kind]) + ' (' + asset.currency + ')';
      document.getElementById('asset-entry-hint').textContent = ENTRY_HINTS[kind];
      fields.namedItem('date').min = asset.purchaseDate;
      fields.namedItem('date').max = localToday();
      fields.namedItem('date').value = existing ? existing.date : localToday();
      fields.namedItem('amount').value = existing ? numberText(existing.amount) : '';

      page.render();
      entryForm.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      if (!existing) fields.namedItem('amount').focus({ preventScroll: true });
    }

    async function saveEntry() {
      if (page.isChanging()) return;
      clearErrors(entryForm);
      const { assetId, kind, existing } = entry;
      const asset = assetOf(assetId);
      const input = { date: entryForm.elements.namedItem('date').value, amount: parseNumber(entryForm.elements.namedItem('amount').value, AMOUNT_DECIMALS) };
      const { date, amount, fieldErrors } = MaxAssets.buildEntry(asset, kind, input, { existing, entries: entriesOf(assetId), today: localToday(), day });
      if (fieldErrors) return refuse(entryForm, fieldErrors);
      await submitting(entryForm, async () => {
        if (kind === 'sale') {
          await saveSale(asset, date, amount);
          announce('Sold: ' + asset.name + '.');
          return;
        }
        const details = { assetId, kind, date, amount };
        const saved = existing ? await ApiClient.updateAssetHistory(page.profileId(), existing.id, details) : await ApiClient.createAssetHistory(page.profileId(), details);
        closeForms();
        page.apply({ assetHistory: [...page.data().assetHistory.filter((other) => other.id !== saved.id), saved] });
        announce(existing ? 'Saved.' : 'Added.');
      });
    }

    // saleDate and saleValue null: not sold after all.
    async function saveSale(asset, saleDate, saleValue) {
      const saved = await ApiClient.updateAsset(page.profileId(), asset.id, { ...asset, saleDate, saleValue });
      closeForms();
      page.apply({ assets: page.data().assets.map((existing) => (existing.id === saved.id ? saved : existing)) });
    }

    async function deleteEntry() {
      if (page.isChanging() || !entry || !entry.existing) return;
      const { assetId, kind, existing } = entry;
      const asset = assetOf(assetId);
      if (kind === 'sale') {
        if (!confirm('Take back the sale of "' + asset.name + '"?\n\nIt counts in its account again, from ' + day(existing.date) + ' on.')) return;
        await deleting(entryForm, async () => {
          await saveSale(asset, null, null);
          announce('Not sold: ' + asset.name + '.');
        });
        return;
      }
      if (!confirm('Delete the ' + kind + ' of ' + day(existing.date) + ' (' + money(existing.amount, asset.currency) + ')?\n\nThis cannot be undone.')) return;
      await deleting(entryForm, async () => {
        await ignoringMissing(ApiClient.deleteAssetHistory(page.profileId(), existing.id));
        closeForms();
        page.apply({ assetHistory: page.data().assetHistory.filter((other) => other.id !== existing.id) });
        announce('Deleted.');
      });
    }

    // ==================== Saving ====================

    // Deleted meanwhile (on another device, for example): gone all the same.
    async function ignoringMissing(call) {
      try {
        await call;
      } catch (error) {
        if (error.status !== 404) throw error;
      }
    }

    // Runs work() with the form's button busy; an error shows in the form.
    async function submitting(form, work) {
      page.setChanging(true);
      setBusy(form, true, 'SAVING…');
      try {
        await work();
      } catch (error) {
        if (error.status === 401) return page.goToSignIn();
        showErrors(form, error);
      } finally {
        page.setChanging(false);
        setBusy(form, false);
      }
    }

    async function deleting(form, work) {
      const deleteButton = form.querySelector('[data-delete]');
      const idleText = deleteButton.textContent;
      page.setChanging(true);
      deleteButton.disabled = true;
      deleteButton.textContent = 'ONE MOMENT…';
      try {
        await work();
      } catch (error) {
        if (error.status === 401) return page.goToSignIn();
        showErrors(form, error);
      } finally {
        page.setChanging(false);
        deleteButton.disabled = false;
        deleteButton.textContent = idleText;
      }
    }

    // ==================== For the page ====================

    function closeForms() {
      assetFormOpen = false;
      editingAsset = null;
      entry = null;
    }

    // The account's assets are closed: nothing stays open for the next one.
    function close() {
      closeForms();
      openAssetId = null;
      entriesShown = ENTRIES_SHOWN;
      status.textContent = '';
    }

    // New data from the server: an open form keeps what was typed, unless what it changes was
    // deleted meanwhile (on another device, for example).
    function dataLoaded() {
      if (editingAsset) {
        editingAsset = assetOf(editingAsset.id);
        if (!editingAsset) assetFormOpen = false;
      }
      if (!entry) return;
      const asset = assetOf(entry.assetId);
      if (!asset) entry = null;
      else if (entry.existing) {
        if (entry.kind === 'sale') entry.existing = asset.saleDate ? { date: asset.saleDate, amount: asset.saleValue } : null;
        else entry.existing = page.data().assetHistory.find((existing) => existing.id === entry.existing.id) || null;
        if (!entry.existing) entry = null;
      }
    }

    function cancel() {
      closeForms();
      page.render();
    }

    assetForm.elements.namedItem('yearlychange').replaceChildren(...MaxAssets.YEARLY_CHANGES.map(([choice, text]) => new Option(text, choice)));
    clearFieldErrorOnInput(assetForm);
    assetForm.addEventListener('input', updateAssetFields);
    assetForm.addEventListener('submit', (event) => {
      event.preventDefault();
      saveAsset();
    });
    assetForm.querySelector('[data-cancel]').addEventListener('click', cancel);
    assetForm.querySelector('[data-delete]').addEventListener('click', deleteAsset);
    clearFieldErrorOnInput(entryForm);
    entryForm.addEventListener('submit', (event) => {
      event.preventDefault();
      saveEntry();
    });
    entryForm.querySelector('[data-cancel]').addEventListener('click', cancel);
    entryForm.querySelector('[data-delete]').addEventListener('click', deleteEntry);

    return {
      panel,
      draw,
      close,
      closeForms,
      cancel,
      dataLoaded,
      openNewForm: () => openAssetForm(null),
      isAdding: () => assetFormOpen && !editingAsset,
    };
  }

  return { create };
})();
