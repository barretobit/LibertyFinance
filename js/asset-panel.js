/* ===== Max: the assets of an account (js/asset-panel.js) =====
 *
 * What ASSETS opens under a Real Estate or Tangible Asset account on the portfolios page:
 *   - the assets, those still owned first, each with the user's share of its value today. Tap one
 *     to open it (one at a time; the only one opens by itself): its full value, what is owed, price,
 *     gain and yearly change, its mortgages, its history, and its buttons.
 *   - + VALUE and + BALANCE (what is still owed of a mortgage) record a dated amount; tap one in the
 *     history to change or delete it.
 *   - + MORTGAGE adds a mortgage; tap one to change it or delete it with its balances.
 *   - SELL records the sale (the asset is worth nothing in the account from that day on);
 *     EDIT SALE changes it or takes it back.
 *   - EDIT opens the asset's form, which also deletes it with its mortgages and its history. + ADD beside ASSETS
 *     opens the same form for a new one. The forms open above the list.
 * The rules: MaxAssets (js/assets.js). Server calls go through ApiClient, form messages through
 * MaxForms. Text that comes from the user or the server is written with textContent only.
 *
 * MaxAssetPanel.create(page) wires the markup of portfolios.html; js/portfolios.js holds the
 * user's data and draws the page. `page` gives it:
 *   data(); isChanging(), setChanging(flag): a save is running, on the whole page;
 *   apply(changes): puts new lists into the data and draws the page; render(): draws the page;
 *   closeOtherForms(); goToSignIn().
 */

const MaxAssetPanel = (() => {
  const { translate } = MaxLanguage;
  const CURRENCIES = ['CHF', 'EUR', 'USD', 'GBP', 'JPY'];
  const AMOUNT_DECIMALS = 4;
  const PERCENT_DECIMALS = 4;
  // An asset's history shows this many at first, and as many more at each SHOW MORE.
  const ENTRIES_SHOWN = 10;
  const ANNOUNCEMENT_SECONDS = 4;

  function create(page) {
    const { localToday, money, signedMoney, percent, signedPercent, dayLabel } = MaxFormat;
    const { clearErrors, showErrors, clearFieldErrorOnInput, setBusy, parseNumber, parsePercent, numberText } = MaxForms;
    const withoutCents = { cents: false };

    const panel = document.getElementById('assets-panel');
    const status = document.getElementById('assets-status');
    const list = document.getElementById('asset-list');
    const empty = document.getElementById('assets-empty');
    const assetForm = document.getElementById('asset-form');
    const entryForm = document.getElementById('asset-entry-form');
    const loanForm = document.getElementById('asset-loan-form');
    const realEstateFields = document.getElementById('asset-real-estate-fields');
    const loanFirstBalance = document.getElementById('asset-loan-first-balance');
    const loanTerms = document.getElementById('asset-loan-terms');
    const loanChangeHint = document.getElementById('asset-loan-change-hint');
    const entryLoanField = document.getElementById('asset-entry-loan-field');
    const percentField = document.getElementById('asset-yearly-percent-field');
    const valueToday = document.getElementById('asset-value-today');

    let account = null;
    // The asset opened in the list, or null; how much of its history shows.
    let openAssetId = null;
    let entriesShown = ENTRIES_SHOWN;
    // The asset form: open or not, and the asset it changes (null: a new one).
    let assetFormOpen = false;
    let editingAsset = null;
    // The mortgage form: null (closed) or { assetId, existing }, existing the loan it changes, null for
    // a new one.
    let loanEdit = null;
    // The value, balance or sale form: null (closed) or { assetId, kind, existing }, existing the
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

    function day(date) {
      return dayLabel(date, localToday());
    }

    function assetOf(assetId) {
      return page.data().assets.find((asset) => asset.id === assetId) || null;
    }

    function entriesOf(assetId) {
      return MaxAssets.entriesOf(page.data().assetHistory, assetId);
    }

    function loansOf(assetId) {
      return MaxAssets.loansOf(page.data().loans, assetId);
    }

    function announce(message) {
      clearTimeout(announcementTimer);
      status.textContent = message;
      announcementTimer = setTimeout(() => {
        status.textContent = '';
      }, ANNOUNCEMENT_SECONDS * 1000);
    }

    function refuse(form, fieldErrors) {
      showErrors(form, { message: translate('Please check the highlighted fields.'), fieldErrors });
      form.elements.namedItem(Object.keys(fieldErrors)[0]).focus();
    }

    // ==================== The list ====================

    // Draws the panel for the account whose assets are open.
    function draw(openAccount) {
      account = openAccount;
      const today = localToday();
      const assets = MaxAssets.ofAccount(page.data().assets, account.id, today);
      if (assets.length === 1 && openAssetId === null) openAssetId = assets[0].id;
      list.setAttribute('aria-label', translate('Assets of {name}', { name: account.name }));
      list.replaceChildren(...assets.map((asset) => assetItem(asset, today)));
      empty.hidden = assets.length > 0 || assetFormOpen;
      assetForm.hidden = !assetFormOpen;
      loanForm.hidden = !loanEdit;
      entryForm.hidden = !entry;
    }

    function assetItem(asset, today) {
      const entries = entriesOf(asset.id);
      const isSold = MaxAssets.isSold(asset, today);
      const worth = MaxAssets.worth(asset, entries, today, loansOf(asset.id));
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
      const meta = isSold ? translate('Sold {day}', { day: day(asset.saleDate) }) : [asset.ownershipPercent < 100 ? translate('{percent} yours', { percent: percent(asset.ownershipPercent) }) : '', translate('Bought {day}', { day: day(asset.purchaseDate) })].filter(Boolean).join(' · ');
      text.append(element('span', 'money-row-name', asset.name), element('span', 'money-row-meta', meta));
      row.append(text, element('span', 'money-row-amount' + (isSold ? ' asset-sold' : ''), money(isSold ? asset.saleValue : worth.ownedValue, asset.currency, withoutCents)));
      item.append(row);
      if (isOpen) item.append(assetDetails(asset, entries, worth, isSold));
      return item;
    }

    function assetDetails(asset, entries, worth, isSold) {
      const details = element('div', 'asset-details');
      const loans = loansOf(asset.id);
      const takesMortgage = loans.length > 0 || MaxAssets.takesMortgage(account, asset, entries);
      const change = MaxAssets.yearlyChange(asset.depreciationPercent);

      const figures = element('dl', 'dashboard-figures');
      const figure = (label, value) => {
        const group = element('div', 'dashboard-figure');
        group.append(element('dt', '', label), element('dd', '', value));
        figures.append(group);
      };
      if (!isSold) {
        figure(translate('Full Value'), money(worth.fullValue, asset.currency, withoutCents));
        if (takesMortgage) figure(loans.length > 1 ? translate('Mortgages') : translate('Mortgage'), money(worth.mortgage, asset.currency, withoutCents));
        figure(translate('Yours ({percent})', { percent: percent(asset.ownershipPercent) }), money(worth.ownedValue, asset.currency, withoutCents));
      }
      figure(translate('Price {day}', { day: day(asset.purchaseDate) }), money(asset.purchaseValue, asset.currency, withoutCents));
      if (asset.buyingCosts > 0) figure(translate('Buying Costs'), money(asset.buyingCosts, asset.currency, withoutCents));
      if (isSold) figure(translate('Sold {day}', { day: day(asset.saleDate) }), money(asset.saleValue, asset.currency, withoutCents));
      if (account.type === 'Real Estate') {
        const gain = MaxAssets.gain(asset, isSold ? asset.saleValue : worth.fullValue);
        // Of the whole home, as its value and its price.
        const label = translate('Gain Since Purchase') + (asset.ownershipPercent < 100 ? ' (100%)' : '');
        figure(label, signedMoney(gain.amount, asset.currency, withoutCents) + ' (' + signedPercent(gain.percent) + ')');
        const loanToValue = MaxAssets.loanToValue(worth);
        if (loanToValue !== null) figure(translate('Loan to Value'), percent(loanToValue));
      }
      if (!isSold && change.choice !== 'same') figure(translate('Each Year'), (change.choice === 'loses' ? '-' : '+') + percent(change.percent));

      const actions = element('div', 'asset-actions');
      const add = (text, name, onClick) => {
        const action = button('asset-action', text, onClick);
        action.setAttribute('aria-label', name + ': ' + asset.name);
        actions.append(action);
      };
      if (!isSold) {
        add('+ ' + translate('Value'), translate('New value'), () => openEntryForm(asset, 'value', null));
        if (loans.length) add('+ ' + translate('Balance'), translate('New balance of a mortgage'), () => openEntryForm(asset, 'mortgage', null));
        if (takesMortgage) add('+ ' + translate('Mortgage'), translate('New mortgage'), () => openLoanForm(asset, null));
      }
      if (asset.saleDate) add(translate('Edit Sale'), translate('Edit the sale'), () => openEntryForm(asset, 'sale', { date: asset.saleDate, amount: asset.saleValue }));
      else add(translate('Sell', { context: 'button' }), translate('Sell', { context: 'button' }), () => openEntryForm(asset, 'sale', null));
      add(translate('Edit'), translate('Edit the asset'), () => openAssetForm(asset));
      details.append(figures, actions);

      if (loans.length && !isSold) {
        const rows = element('ul', 'money-rows');
        rows.setAttribute('aria-label', translate('Mortgages of {name}', { name: asset.name }));
        rows.append(...loans.map((loan) => loanRow(asset, loan, entries)));
        details.append(element('h4', 'dashboard-label asset-history-title', translate('Mortgages')), rows);
      }

      if (entries.length) {
        const rows = element('ul', 'money-rows');
        rows.setAttribute('aria-label', translate('History of {name}', { name: asset.name }));
        rows.append(...entries.slice(0, entriesShown).map((existing) => entryRow(asset, existing)));
        details.append(element('h4', 'dashboard-label asset-history-title', translate('History')), rows);
        const hiddenCount = entries.length - entriesShown;
        if (hiddenCount > 0) {
          details.append(
            button('footer-action money-copy', translate('Show More ({count})', { count: MaxFormat.number(hiddenCount) }), () => {
              entriesShown += ENTRIES_SHOWN;
              page.render();
            }),
          );
        }
      }
      return details;
    }

    // A mortgage and what is owed of it today: a button that opens it in the form.
    function loanRow(asset, loan, entries) {
      const item = element('li');
      const row = button('money-row', undefined, () => openLoanForm(asset, loan));
      row.setAttribute('aria-controls', loanForm.id);
      row.setAttribute('aria-expanded', String(Boolean(loanEdit && loanEdit.existing && loanEdit.existing.id === loan.id)));
      const terms = loan.goesDown ? percent(loan.ratePercent) + ' · ' + translate('{amount} a month', { amount: money(loan.monthlyPayment, asset.currency) }) : translate('Does not go down');
      const text = element('span', 'money-row-text');
      text.append(element('span', 'money-row-name', loan.name), element('span', 'money-row-meta', terms));
      row.append(text, element('span', 'money-row-amount', money(MaxValuation.loanOwed(loan, entries, localToday()), asset.currency, withoutCents)));
      item.append(row);
      return item;
    }

    // A dated value, or balance of a mortgage: a button that opens it in the form.
    function entryRow(asset, existing) {
      const item = element('li');
      const row = button('money-row', undefined, () => openEntryForm(asset, existing.kind, existing));
      row.setAttribute('aria-controls', entryForm.id);
      row.setAttribute('aria-expanded', String(Boolean(entry && entry.existing && entry.kind !== 'sale' && entry.existing.id === existing.id)));
      const text = element('span', 'money-row-text');
      const loan = existing.kind === 'mortgage' ? loansOf(asset.id).find((other) => other.id === existing.loanId) : null;
      text.append(element('span', 'money-row-name', loan ? loan.name : MaxAssets.ENTRY_NAMES[existing.kind]), element('span', 'money-row-meta', day(existing.date)));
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
      assetForm.querySelector('.profile-form-title').textContent = asset ? translate('Edit Asset') : translate('New Asset');
      assetForm.querySelector('[type="submit"]').textContent = asset ? translate('Save') : translate('Add');
      assetForm.querySelector('[data-delete]').hidden = !asset;

      fields.namedItem('name').value = asset ? asset.name : '';
      fields.namedItem('name').placeholder = isRealEstate ? translate('e.g. Flat in Zurich') : translate('e.g. Car');
      const currency = asset ? asset.currency : account.currency;
      // A currency outside the list (stored by Luc, for example) is offered too, so it stays.
      const currencies = CURRENCIES.includes(currency) ? CURRENCIES : [...CURRENCIES, currency];
      fields.namedItem('currency').replaceChildren(...currencies.map((code) => new Option(code, code)));
      fields.namedItem('currency').value = currency;
      fields.namedItem('purchasedate').max = localToday();
      fields.namedItem('purchasedate').value = asset ? asset.purchaseDate : localToday();
      fields.namedItem('purchasevalue').value = asset ? numberText(asset.purchaseValue) : '';
      fields.namedItem('buyingcosts').value = asset && asset.buyingCosts ? numberText(asset.buyingCosts) : '';
      realEstateFields.hidden = !isRealEstate;
      const change = asset ? MaxAssets.yearlyChange(asset.depreciationPercent) : { choice: isRealEstate ? 'same' : 'loses', percent: 0 };
      fields.namedItem('yearlychange').value = change.choice;
      fields.namedItem('yearlypercent').value = change.percent ? numberText(change.percent) : '';
      fields.namedItem('ownership').value = asset ? numberText(asset.ownershipPercent) : '100';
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
        buyingCosts: parseNumber(text('buyingcosts'), AMOUNT_DECIMALS),
        yearlyChange: text('yearlychange'),
        yearlyPercent: parsePercent(text('yearlypercent'), PERCENT_DECIMALS),
        ownership: parsePercent(text('ownership'), PERCENT_DECIMALS),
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
        const { ownedValue } = MaxAssets.worth({ ...asset, id }, entriesOf(id), localToday(), loansOf(id));
        valueToday.textContent = translate('Yours Today {amount}', { amount: money(ownedValue, asset.currency, withoutCents) });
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
        const saved = changed ? await ApiClient.updateAsset(changed.id, asset) : await ApiClient.createAsset(asset);
        const moved = [];
        if (changed && changed.purchaseDate !== saved.purchaseDate) {
          for (const balance of MaxAssets.balancesAtPurchase(changed, entriesOf(changed.id))) {
            moved.push(await ApiClient.updateAssetHistory(balance.id, { ...balance, date: saved.purchaseDate }));
          }
        }
        openAssetId = saved.id;
        entriesShown = ENTRIES_SHOWN;
        closeForms();
        const { assets, assetHistory } = page.data();
        const wasMoved = (entry) => moved.some((other) => other.id === entry.id);
        page.apply({ assets: [...assets.filter((existing) => existing.id !== saved.id), saved], assetHistory: [...assetHistory.filter((entry) => !wasMoved(entry)), ...moved] });
        announce(changed ? translate('Saved: {name}.', { name: saved.name }) : translate('Added: {name}.', { name: saved.name }));
      });
    }

    async function deleteAsset() {
      const asset = editingAsset;
      if (page.isChanging() || !asset) return;
      const { name } = asset;
      let question = translate('Delete "{name}"?', { name });
      if (loansOf(asset.id).length) question = translate('Delete "{name}" with its mortgages and its history?', { name });
      else if (entriesOf(asset.id).length) question = translate('Delete "{name}" with its history?', { name });
      if (!confirm(question + '\n\n' + translate('This cannot be undone. If you sold it, use Sell instead: it keeps the past values.'))) return;
      await deleting(assetForm, async () => {
        await ignoringMissing(ApiClient.deleteAsset(asset.id));
        openAssetId = null;
        closeForms();
        const { assets, assetHistory, loans } = page.data();
        const isOfAnother = (existing) => existing.assetId !== asset.id;
        page.apply({ assets: assets.filter((existing) => existing.id !== asset.id), assetHistory: assetHistory.filter(isOfAnother), loans: loans.filter(isOfAnother) });
        announce(translate('Deleted: {name}.', { name: asset.name }));
      });
    }

    // ==================== The mortgage form ====================

    // loan: the one to change, or null for a new one, which also asks for its first balance.
    function openLoanForm(asset, loan) {
      page.closeOtherForms();
      closeForms();
      loanEdit = { assetId: asset.id, existing: loan };
      clearErrors(loanForm);
      const fields = loanForm.elements;
      loanForm.querySelector('.profile-form-title').textContent = (loan ? translate('Edit Mortgage') : translate('New Mortgage')) + ' · ' + asset.name;
      loanForm.querySelector('[type="submit"]').textContent = loan ? translate('Save') : translate('Add');
      loanForm.querySelector('[data-delete]').hidden = !loan;
      document.getElementById('asset-loan-amount-label').textContent = translate('Amount Owed') + ' (' + asset.currency + ')';
      document.getElementById('asset-loan-payment-label').textContent = translate('Monthly Payment') + ' (' + asset.currency + ')';
      fields.namedItem('name').value = loan ? loan.name : loansOf(asset.id).length ? '' : translate('Mortgage');
      fields.namedItem('amount').value = '';
      fields.namedItem('date').min = asset.purchaseDate;
      fields.namedItem('date').max = localToday();
      fields.namedItem('date').value = asset.purchaseDate;
      loanFirstBalance.hidden = Boolean(loan);
      fields.namedItem('goesdown').value = loan && loan.goesDown ? 'yes' : 'no';
      fields.namedItem('rate').value = loan && loan.goesDown ? numberText(loan.ratePercent) : '';
      fields.namedItem('payment').value = loan && loan.goesDown ? numberText(loan.monthlyPayment) : '';
      updateLoanFields();

      page.render();
      loanForm.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      if (!loan) fields.namedItem(fields.namedItem('name').value ? 'amount' : 'name').focus({ preventScroll: true });
    }

    // The rate and the payment only for a debt that goes down.
    function updateLoanFields() {
      const goesDown = loanForm.elements.namedItem('goesdown').value === 'yes';
      loanTerms.hidden = !goesDown;
      loanChangeHint.hidden = !(goesDown && loanEdit && loanEdit.existing && loanEdit.existing.goesDown);
    }

    async function saveLoan() {
      if (page.isChanging()) return;
      clearErrors(loanForm);
      const { assetId, existing } = loanEdit;
      const text = (name) => loanForm.elements.namedItem(name).value;
      const input = {
        name: text('name').trim(),
        amount: parseNumber(text('amount'), AMOUNT_DECIMALS),
        date: text('date'),
        goesDown: text('goesdown') === 'yes',
        ratePercent: parsePercent(text('rate'), PERCENT_DECIMALS),
        monthlyPayment: parseNumber(text('payment'), AMOUNT_DECIMALS),
      };
      const owed = existing ? MaxValuation.loanOwed(existing, entriesOf(assetId), localToday()) : 0;
      const { loan, balance, fieldErrors } = MaxAssets.buildLoan(assetOf(assetId), input, { existing, owed, today: localToday(), day });
      if (fieldErrors) return refuse(loanForm, fieldErrors);
      await submitting(loanForm, async () => {
        const saved = existing ? await ApiClient.updateLoan(existing.id, loan) : await ApiClient.createLoan(loan);
        const newEntries = balance ? [await createFirstBalance(saved, balance)] : [];
        closeForms();
        const { loans, assetHistory } = page.data();
        page.apply({ loans: [...loans.filter((other) => other.id !== saved.id), saved], assetHistory: [...assetHistory, ...newEntries] });
        announce(existing ? translate('Saved: {name}.', { name: saved.name }) : translate('Added: {name}.', { name: saved.name }));
      });
    }

    // Without its first balance a loan would owe nothing: it goes again when that cannot be saved.
    async function createFirstBalance(loan, balance) {
      try {
        return await ApiClient.createAssetHistory({ assetId: loan.assetId, kind: 'mortgage', loanId: loan.id, ...balance });
      } catch (error) {
        await ApiClient.deleteLoan(loan.id).catch(() => {});
        throw error;
      }
    }

    async function deleteLoan() {
      if (page.isChanging() || !loanEdit || !loanEdit.existing) return;
      const loan = loanEdit.existing;
      if (!confirm(translate('Delete "{name}" with all its balances?', { name: loan.name }) + '\n\n' + translate('This cannot be undone, and past net worth changes too. If you paid it off, add a balance of 0 instead: it keeps the past values.'))) return;
      await deleting(loanForm, async () => {
        await ignoringMissing(ApiClient.deleteLoan(loan.id));
        closeForms();
        const { assets, loans, assetHistory } = page.data();
        const loansLeft = loans.filter((other) => other.id !== loan.id);
        // With its last loan the asset owes nothing: the API then clears the mortgage from before the loans.
        const isLast = !loansLeft.some((other) => other.assetId === loan.assetId);
        page.apply({
          assets: isLast ? assets.map((asset) => (asset.id === loan.assetId ? { ...asset, mortgageAtPurchase: null } : asset)) : assets,
          loans: loansLeft,
          assetHistory: assetHistory.filter((existing) => existing.loanId !== loan.id),
        });
        announce(translate('Deleted: {name}.', { name: loan.name }));
      });
    }

    // ==================== The form of a value, a balance or a sale ====================

    // What the form says for each kind.
    const ENTRY_TEXTS = {
      value: {
        newTitle: translate('New Value'),
        editTitle: translate('Edit Value'),
        add: translate('Add'),
        remove: translate('Delete Value'),
        amount: translate('Value'),
        hint: translate('What the whole asset (100%) is worth that day, before any mortgage. It counts from that day on, and any yearly change goes on from it.'),
      },
      mortgage: {
        newTitle: translate('New Balance'),
        editTitle: translate('Edit Balance'),
        add: translate('Add'),
        remove: translate('Delete Balance'),
        amount: translate('Balance'),
        hint: translate('What is still owed of this mortgage that day (100%), as the bank says. It counts from that day on.'),
      },
      sale: {
        newTitle: translate('New Sale'),
        editTitle: translate('Edit Sale'),
        add: translate('Sell', { context: 'button' }),
        remove: translate('Not sold: take the sale back'),
        amount: translate('Price'),
        hint: translate('The whole price (100%). From that day on the asset is worth nothing here: add what you received as a deposit to the account it went to.'),
      },
    };

    function openEntryForm(asset, kind, existing) {
      page.closeOtherForms();
      closeForms();
      entry = { assetId: asset.id, kind, existing };
      clearErrors(entryForm);
      const fields = entryForm.elements;
      const texts = ENTRY_TEXTS[kind];
      entryForm.querySelector('.profile-form-title').textContent = (existing ? texts.editTitle : texts.newTitle) + ' · ' + asset.name;
      entryForm.querySelector('[type="submit"]').textContent = existing ? translate('Save') : texts.add;
      const deleteButton = entryForm.querySelector('[data-delete]');
      deleteButton.hidden = !existing;
      deleteButton.textContent = texts.remove;
      document.getElementById('asset-entry-amount-label').textContent = texts.amount + ' (' + asset.currency + ')';
      document.getElementById('asset-entry-hint').textContent = texts.hint;
      const loans = kind === 'mortgage' ? loansOf(asset.id) : [];
      fields.namedItem('loan').replaceChildren(...loans.map((loan) => new Option(loan.name, String(loan.id))));
      if (existing && existing.loanId) fields.namedItem('loan').value = String(existing.loanId);
      entryLoanField.hidden = loans.length < 2;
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
      const loanId = kind === 'mortgage' ? Number(entryForm.elements.namedItem('loan').value) || null : null;
      const input = { date: entryForm.elements.namedItem('date').value, amount: parseNumber(entryForm.elements.namedItem('amount').value, AMOUNT_DECIMALS), loanId };
      const { date, amount, fieldErrors } = MaxAssets.buildEntry(asset, kind, input, { existing, entries: entriesOf(assetId), today: localToday(), day });
      if (fieldErrors) return refuse(entryForm, fieldErrors);
      await submitting(entryForm, async () => {
        if (kind === 'sale') {
          await saveSale(asset, date, amount);
          announce(translate('Sold: {name}.', { name: asset.name }));
          return;
        }
        const details = { assetId, kind, loanId, date, amount };
        const saved = existing ? await ApiClient.updateAssetHistory(existing.id, details) : await ApiClient.createAssetHistory(details);
        closeForms();
        page.apply({ assetHistory: [...page.data().assetHistory.filter((other) => other.id !== saved.id), saved] });
        announce(existing ? translate('Saved.') : translate('Added.'));
      });
    }

    // saleDate and saleValue null: not sold after all.
    async function saveSale(asset, saleDate, saleValue) {
      const saved = await ApiClient.updateAsset(asset.id, { ...asset, saleDate, saleValue });
      closeForms();
      page.apply({ assets: page.data().assets.map((existing) => (existing.id === saved.id ? saved : existing)) });
    }

    async function deleteEntry() {
      if (page.isChanging() || !entry || !entry.existing) return;
      const { assetId, kind, existing } = entry;
      const asset = assetOf(assetId);
      if (kind === 'sale') {
        if (!confirm(translate('Take back the sale of "{name}"?', { name: asset.name }) + '\n\n' + translate('It counts in its account again, from {day} on.', { day: day(existing.date) }))) return;
        await deleting(entryForm, async () => {
          await saveSale(asset, null, null);
          announce(translate('Not sold: {name}.', { name: asset.name }));
        });
        return;
      }
      const values = { day: day(existing.date), amount: money(existing.amount, asset.currency) };
      const question = kind === 'value' ? translate('Delete the value of {day} ({amount})?', values) : translate('Delete the balance of {day} ({amount})?', values);
      if (!confirm(question + '\n\n' + translate('This cannot be undone.'))) return;
      await deleting(entryForm, async () => {
        await ignoringMissing(ApiClient.deleteAssetHistory(existing.id));
        closeForms();
        page.apply({ assetHistory: page.data().assetHistory.filter((other) => other.id !== existing.id) });
        announce(translate('Deleted.'));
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
      setBusy(form, true, translate('Saving…'));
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
      deleteButton.textContent = translate('One moment…');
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
      loanEdit = null;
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
      if (loanEdit && loanEdit.existing) loanEdit.existing = page.data().loans.find((loan) => loan.id === loanEdit.existing.id) || null;
      if (loanEdit && (!assetOf(loanEdit.assetId) || (!loanEdit.existing && loanFirstBalance.hidden))) loanEdit = null;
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
    clearFieldErrorOnInput(loanForm);
    loanForm.addEventListener('input', updateLoanFields);
    loanForm.addEventListener('submit', (event) => {
      event.preventDefault();
      saveLoan();
    });
    loanForm.querySelector('[data-cancel]').addEventListener('click', cancel);
    loanForm.querySelector('[data-delete]').addEventListener('click', deleteLoan);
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
