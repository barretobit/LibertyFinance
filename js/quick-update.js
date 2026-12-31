/* ===== Max quick update (js/quick-update.js) =====
 *
 * The UPDATE ACCOUNTS card of the dashboard: every open account whose value is entered by hand
 * (those with automatic values, metal among them, follow the market), one line each, with its value and the day of its latest transaction. Tap one and a short form
 * opens under it: the type (the one the account used last), the amount and the day (today, or
 * the last day used on this visit). While typing it says what the account will be worth.
 *   - SAVE & NEXT saves and opens the next account without a transaction this month, so the
 *     whole account is updated in one go; SAVE saves and closes. UNDO deletes what was saved.
 *   - The accounts used last come first, those without activity for long at the end. An account
 *     just saved moves up, except while SAVE & NEXT goes through them: no line moves then. The
 *     first SHOWN_AT_FIRST show, SHOW ALL the rest.
 *   - Changing or deleting older transactions, and notes: on the portfolios page.
 *
 * The rules of a transaction come from MaxTransactions (js/transactions.js), values from
 * MaxValuation (js/valuation.js). The first functions have no page access and are tested in
 * tests/max-quick-update.test.js; connect() runs the card, for js/dashboard.js.
 */

const MaxQuickUpdate = (() => {
  const { translate } = MaxLanguage;
  const AMOUNT_DECIMALS = 4;
  const QUANTITY_DECIMALS = 6;
  const SHOWN_AT_FIRST = 6;
  // Short enough for five side by side on a phone.
  const SHORT_TYPE_NAMES = { deposit: translate('Deposit'), withdrawal: translate('Withdraw'), valuation: translate('Value'), buy: translate('Buy'), sell: translate('Sell') };
  // The type offered first on an account without transactions.
  const FIRST_TYPES = { 'Cash Account': 'deposit' };

  // ==================== Rules ====================

  // The lines of the card: { account (as the API sent it), portfolioName, value (in the account's
  // currency), updatedOn (the day of its latest transaction, else its opening day), latestId (the
  // id of that transaction, else 0), isUpdated (that day is in this month) }. dashboard: MaxValuation.buildDashboard(), open accounts only.
  function accountLines(data, dashboard, today) {
    const accountsById = new Map(data.accounts.map((account) => [account.id, account]));
    const latestTransactions = new Map();
    data.transactions
      .filter((transaction) => transaction.date <= today)
      .forEach((transaction) => {
        const latest = latestTransactions.get(transaction.accountId);
        if (!latest || transaction.date > latest.date || (transaction.date === latest.date && transaction.id > latest.id)) latestTransactions.set(transaction.accountId, transaction);
      });
    return dashboard.portfolios.flatMap((portfolio) =>
      portfolio.accounts
        .map(({ id, value }) => ({ account: accountsById.get(id), value }))
        .filter(({ account }) => MaxTransactions.takesTransactions(account) && !MaxTransactions.hasAutomaticValues(account))
        .map(({ account, value }) => {
          const latest = latestTransactions.get(account.id);
          const updatedOn = latest ? latest.date : account.openingDate;
          return { account, portfolioName: portfolio.name, value, updatedOn, latestId: latest ? latest.id : 0, isUpdated: updatedOn.substring(0, 7) === today.substring(0, 7) };
        }),
    );
  }

  // The ids of the lines, the one with the latest activity first; on the same day, the one whose
  // transaction was entered last.
  function orderOf(lines) {
    return [...lines]
      .sort((first, second) => second.updatedOn.localeCompare(first.updatedOn) || second.latestId - first.latestId)
      .map((line) => line.account.id);
  }

  // The type of the account's latest transaction, when it can still have it, else the usual one.
  function firstTypeFor(account, transactions) {
    const types = MaxTransactions.typesFor(account, transactions);
    const [latest] = MaxTransactions.latestFirst(transactions, account.id);
    if (latest && types.includes(latest.type)) return latest.type;
    return FIRST_TYPES[account.type] || 'valuation';
  }

  // The next line not updated this month after the account's, from the top again after the
  // last; null when there is none.
  function nextAccountId(lines, accountId) {
    const index = lines.findIndex((line) => line.account.id === accountId);
    const next = [...lines.slice(index + 1), ...lines.slice(0, Math.max(0, index))].find((line) => !line.isUpdated);
    return next ? next.account.id : null;
  }

  // What a new transaction makes of the account today: { before, after } in its currency; isReplaced: a later valuation already says what the account is worth.
  function outcomeOf(account, transaction, transactions, today) {
    const own = transactions.filter((other) => other.accountId === account.id);
    const withNew = [...own, { ...transaction, id: Infinity }];
    return {
      before: MaxValuation.recordedBalance(account, own, today),
      after: MaxValuation.recordedBalance(account, withNew, today),
      isReplaced: !MaxTransactions.isTrade(transaction.type) && own.some((other) => other.type === 'valuation' && other.date > transaction.date && other.date <= today),
    };
  }

  // ==================== The card ====================

  // onSaved(transaction) and onDeleted(id): the user's transactions changed; the page changes
  // its data and draws again. onSignedOut(): the session is over.
  function connect({ onSaved, onDeleted, onSignedOut }) {
    const { localToday, money, signedMoney, signedPercent, smallestShown, dayLabel } = MaxFormat;
    const card = document.getElementById('quick-update');
    const progress = document.getElementById('quick-progress');
    const list = document.getElementById('quick-list');
    const showAllButton = document.getElementById('quick-show-all');
    const status = document.getElementById('quick-status');
    const undoButton = document.getElementById('quick-undo');
    const form = document.getElementById('quick-form');
    const fields = form.elements;
    const types = document.getElementById('quick-types');
    const outcome = document.getElementById('quick-outcome');
    const saveButton = form.querySelector('[data-save]');
    const submitButton = form.querySelector('[type="submit"]');
    const withoutCents = { cents: false };

    let data = null;
    let lines = [];
    let order = [];
    let showsAll = false;
    let openAccountId = null;
    let type = null;
    // The day the next form starts with, once another than today was used; null: today.
    let lastDate = null;
    let savedTransaction = null;
    let busy = false;
    // True while SAVE & NEXT goes on to another account: the lines stay where they are.
    let goingToNext = false;
    // The line of each account, kept while the card is drawn again: the form inside one stays.
    const items = new Map();

    function element(tagName, className, text) {
      const node = document.createElement(tagName);
      if (className) node.className = className;
      if (text !== undefined) node.textContent = text;
      return node;
    }

    const lineOf = (accountId) => lines.find((line) => line.account.id === accountId);

    // ----- The lines -----

    function render(newData, dashboard) {
      const today = localToday();
      data = newData;
      lines = accountLines(data, dashboard, today);
      const ids = new Set(lines.map((line) => line.account.id));
      if (openAccountId || goingToNext) {
        order = order.filter((id) => ids.has(id));
        order.push(...orderOf(lines.filter((line) => !order.includes(line.account.id))));
      } else {
        order = orderOf(lines);
      }
      lines.sort((first, second) => order.indexOf(first.account.id) - order.indexOf(second.account.id));
      if (openAccountId && !ids.has(openAccountId)) close();
      draw(today);
    }

    function draw(today) {
      card.toggleAttribute('data-empty', lines.length === 0);
      progress.textContent = translate('{count}/{total} this month', { count: lines.filter((line) => line.isUpdated).length, total: lines.length });
      const shown = showsAll ? lines : lines.slice(0, SHOWN_AT_FIRST);
      const shownItems = shown.map((line) => drawLine(line, today));
      // Nothing is moved while the same lines show: what has the focus keeps it.
      if (shownItems.length !== list.children.length || shownItems.some((item, index) => list.children[index] !== item)) list.replaceChildren(...shownItems);
      showAllButton.hidden = lines.length <= SHOWN_AT_FIRST;
      showAllButton.textContent = showsAll ? translate('Show Less') : translate('Show All ({count})', { count: lines.length });
      showAllButton.setAttribute('aria-expanded', String(showsAll));
      undoButton.hidden = !savedTransaction;
    }

    function drawLine({ account, portfolioName, value, updatedOn, isUpdated }, today) {
      let item = items.get(account.id);
      if (!item) {
        item = element('li', 'quick-item');
        const row = element('button', 'money-row quick-row');
        row.type = 'button';
        row.setAttribute('aria-controls', form.id);
        const text = element('span', 'money-row-text');
        text.append(element('span', 'money-row-name'), element('span', 'money-row-meta'));
        row.append(element('span', 'quick-mark'), text, element('span', 'money-row-amount'));
        row.addEventListener('click', () => {
          if (busy) return;
          if (openAccountId === account.id) close();
          else open(account.id);
          draw(localToday());
        });
        item.append(row);
        items.set(account.id, item);
      }
      const row = item.firstElementChild;
      row.setAttribute('aria-expanded', String(openAccountId === account.id));
      row.querySelector('.quick-mark').classList.toggle('quick-mark-done', isUpdated);
      row.querySelector('.money-row-name').textContent = account.name;
      row.querySelector('.money-row-meta').textContent = dayLabel(updatedOn, today) + ' · ' + portfolioName;
      row.querySelector('.money-row-amount').textContent = money(value, account.currency, withoutCents);
      return item;
    }

    // ----- The form -----

    function open(accountId) {
      const { account } = lineOf(accountId);
      openAccountId = accountId;
      if (lines.findIndex((line) => line.account.id === accountId) >= SHOWN_AT_FIRST) showsAll = true;
      form.reset();
      MaxForms.clearErrors(form);
      form.setAttribute('aria-label', translate('New transaction of {account}', { account: account.name }));
      fields.namedItem('date').max = localToday();
      fields.namedItem('date').value = lastDate || localToday();
      const symbols = [...new Set(MaxTransactions.latestFirst(data.transactions, accountId).map((transaction) => transaction.symbol).filter(Boolean))];
      document.getElementById('quick-symbols').replaceChildren(...symbols.map((symbol) => new Option(symbol, symbol)));
      types.replaceChildren(
        ...MaxTransactions.typesFor(account, data.transactions).map((name) => {
          const button = element('button', 'auth-switch-button', SHORT_TYPE_NAMES[name]);
          button.type = 'button';
          button.dataset.type = name;
          button.setAttribute('aria-label', MaxTransactions.TYPE_NAMES[name]);
          button.addEventListener('click', () => {
            MaxForms.clearErrors(form);
            showType(name);
            focusFirstField();
          });
          return button;
        }),
      );
      types.style.setProperty('--type-count', String(types.children.length));
      const hasNext = nextAccountId(lines, accountId) != null;
      saveButton.hidden = !hasNext;
      submitButton.textContent = hasNext ? translate('Save & Next') : translate('Save');
      showType(firstTypeFor(account, data.transactions));
      draw(localToday());
      items.get(accountId).append(form);
      form.hidden = false;
      items.get(accountId).scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      focusFirstField();
    }

    function close() {
      openAccountId = null;
      form.hidden = true;
      // Out of the line: an account that goes away does not take the form with it.
      card.append(form);
    }

    function focusFirstField() {
      fields.namedItem(MaxTransactions.isTrade(type) ? 'symbol' : 'amount').focus({ preventScroll: true });
    }

    // Shows the fields that fit the type.
    function showType(name) {
      type = name;
      const { account } = lineOf(openAccountId);
      const isTrade = MaxTransactions.isTrade(type);
      [...types.children].forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.type === type)));
      document.getElementById('quick-amount-field').hidden = isTrade;
      document.getElementById('quick-trade-fields').hidden = !isTrade;
      document.getElementById('quick-amount-label').textContent = (type === 'valuation' ? translate('Value') : translate('Amount')) + ' (' + account.currency + ')';
      document.getElementById('quick-price-label').textContent = translate('Price') + ' (' + account.currency + ')';
      document.getElementById('quick-fee-label').textContent = translate('Fee') + ' (' + account.currency + ')';
      showOutcome();
    }

    // The form's fields; a number is null when empty and NaN when it is not one.
    function input() {
      const amountText = fields.namedItem('amount').value.trim();
      // Only a valuation can be below zero (an overdrawn account).
      const isNegative = type === 'valuation' && /^[-−]/.test(amountText);
      const amount = MaxForms.parseNumber(isNegative ? amountText.substring(1) : amountText, AMOUNT_DECIMALS);
      return {
        type,
        date: fields.namedItem('date').value,
        amount: isNegative && amount != null ? -amount : amount,
        symbol: fields.namedItem('symbol').value,
        quantity: MaxForms.parseNumber(fields.namedItem('quantity').value, QUANTITY_DECIMALS),
        unitPrice: MaxForms.parseNumber(fields.namedItem('unitprice').value, QUANTITY_DECIMALS),
        fee: MaxForms.parseNumber(fields.namedItem('fee').value, AMOUNT_DECIMALS),
        notes: '',
      };
    }

    function builtTransaction() {
      return MaxTransactions.build(lineOf(openAccountId).account, input(), { transactions: data.transactions, today: localToday() });
    }

    // What the transaction typed so far does, or nothing while it is not complete.
    function showOutcome() {
      const { account } = lineOf(openAccountId);
      const { transaction } = builtTransaction();
      outcome.textContent = transaction ? outcomeText(account, transaction) : '';
      outcome.hidden = !transaction;
    }

    function outcomeText(account, transaction) {
      const { before, after, isReplaced } = outcomeOf(account, transaction, data.transactions, localToday());
      if (isReplaced) return translate('Value stays {amount}: a later valuation counts', { amount: money(before, account.currency) });
      if (MaxTransactions.isTrade(transaction.type)) {
        const amount = money(Math.abs(transaction.amount), account.currency);
        return transaction.type === 'buy' ? translate('Costs {amount}', { amount }) : translate('Brings {amount}', { amount });
      }
      const change = after - before;
      const changePercent = transaction.type === 'valuation' && before > 0 ? ' (' + signedPercent((change / before) * 100) + ')' : '';
      const changeText = Math.abs(change) < smallestShown(true) ? translate('No change') : signedMoney(change, account.currency) + changePercent;
      return translate('New value {amount}', { amount: money(after, account.currency) }) + ' · ' + changeText;
    }

    function setBusy(isBusy) {
      busy = isBusy;
      saveButton.disabled = isBusy;
      undoButton.disabled = isBusy;
    }

    async function save(goesToNext) {
      if (busy || !openAccountId) return;
      const { account } = lineOf(openAccountId);
      MaxForms.clearErrors(form);
      const { transaction, fieldErrors } = builtTransaction();
      if (fieldErrors) {
        MaxForms.showErrors(form, { message: translate('Please check the highlighted fields.'), fieldErrors });
        fields.namedItem(Object.keys(fieldErrors)[0]).focus();
        return;
      }

      setBusy(true);
      MaxForms.setBusy(form, true, translate('Saving…'));
      try {
        const saved = await ApiClient.createTransaction(transaction);
        lastDate = transaction.date === localToday() ? null : transaction.date;
        savedTransaction = saved;
        MaxForms.setBusy(form, false);
        const nextId = goesToNext ? nextAccountId(lines, account.id) : null;
        close();
        // Draws the card again through render(), with the new value.
        goingToNext = nextId != null;
        onSaved(saved);
        const { amount, direction } = MaxTransactions.movement(account, saved);
        const amountText = direction === 0 ? money(amount, account.currency) : signedMoney(amount, account.currency);
        const isAllDone = lines.every((line) => line.isUpdated);
        const savedText =
          saved.type === 'deposit' || saved.type === 'withdrawal'
            ? translate('{account}: {amount} saved.', { account: account.name, amount: amountText })
            : translate('{account}: {type} {amount} saved.', { account: account.name, type: MaxTransactions.TYPE_NAMES[saved.type], amount: amountText });
        status.textContent = savedText + (isAllDone ? ' ' + translate('Every account is updated this month.') : '');
        if (nextId && lineOf(nextId)) open(nextId);
        else items.get(account.id).firstElementChild.focus({ preventScroll: true });
      } catch (error) {
        MaxForms.setBusy(form, false);
        if (error.status === 401) return onSignedOut();
        MaxForms.showErrors(form, error);
      } finally {
        goingToNext = false;
        setBusy(false);
      }
    }

    async function undo() {
      if (busy || !savedTransaction) return;
      const { id } = savedTransaction;
      setBusy(true);
      undoButton.textContent = translate('Removing…');
      try {
        try {
          await ApiClient.deleteTransaction(id);
        } catch (error) {
          // Deleted meanwhile (on another device, for example): gone all the same.
          if (error.status !== 404) throw error;
        }
        savedTransaction = null;
        onDeleted(id);
        status.textContent = translate('Removed.');
        if (openAccountId) showOutcome();
      } catch (error) {
        if (error.status === 401) return onSignedOut();
        status.textContent = translate('Not removed: {reason}', { reason: error.message });
      } finally {
        undoButton.textContent = translate('Undo');
        setBusy(false);
      }
    }

    MaxForms.clearFieldErrorOnInput(form);
    form.addEventListener('input', showOutcome);
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      save(true);
    });
    saveButton.addEventListener('click', () => save(false));
    undoButton.addEventListener('click', undo);
    showAllButton.addEventListener('click', () => {
      showsAll = !showsAll;
      const openIndex = lines.findIndex((line) => line.account.id === openAccountId);
      if (!showsAll && openIndex >= SHOWN_AT_FIRST) close();
      draw(localToday());
    });

    return { render, isBusy: () => busy };
  }

  return { accountLines, orderOf, firstTypeFor, nextAccountId, outcomeOf, connect };
})();
