/* ===== Max incomes and expenses (incomes.html, expenses.html) =====
 *
 * The user's incomes, or their planned expenses, a year at a time. Both pages run this
 * script: data-money="incomes" or "expenses" on <body> says which one it is.
 *   - the year card: ‹ year › and the year's totals in the main currency; ?year=<year>
 *     opens a year (kept in the address).
 *     Incomes: the total, a month on average (over the months with an income) and the
 *     change against the year before (for the year in progress: over its months so far).
 *     Expenses: what the plan costs over the year, a month on average and the change
 *     against the plan of the year before.
 *     Under them the year's twelve months as bars (js/year-chart.js).
 *   - the list: incomes by month, the latest first, as a table (month, day, source, amount),
 *     with a total for a month that has several; expenses
 *     the costliest first. Tap one to change or delete it; + NEW adds one. The form opens
 *     above the list. An expense is monthly, yearly (in its month, or spread over the year)
 *     or once (a one-off, in its month).
 *   - expenses only: COPY TO <next year> adds a copy of each monthly and yearly expense of the
 *     year to the next one, for planning it; one-off expenses are not copied. A year without a plan
 *     goes on with the last one before it (MaxValuation.planFor()): it shows COPY FROM <that year>,
 *     and its first expense asks whether to copy the others too, as from then on only its own count.
 * The numbers come from MaxValuation (buildIncomeYear(), buildExpenseYear()); amounts in
 * another currency are converted at today's rates (MaxMarket), 1:1 until they load.
 * Server calls go through ApiClient, form messages through MaxForms.
 *
 * No session: the sign in page. Refresh: pull the page down
 * (js/pull-refresh.js in the installed app); an open form keeps what was typed in it.
 * Text that comes from the user or the server is written with textContent only.
 */

(() => {
  const { translate, translateCount } = MaxLanguage;
  const SIGN_IN_PAGE = 'sign-in.html';
  const CURRENCIES = ['CHF', 'EUR', 'USD', 'GBP', 'JPY'];
  // The expense form offers the years from this many before the current one to the next one.
  const PAST_YEARS = 10;
  const ANNOUNCEMENT_SECONDS = 4;
  // Amounts are stored with 4 decimals at most.
  const AMOUNT_DECIMALS = 4;
  const PAYMENT_MONTH_HINTS = {
    yearly: translate('Spread: a twelfth counts every month.'),
    once: translate('Paid a single time. Copy to the next year leaves it out.'),
  };

  const { localToday, smallestShown, money, signedMoney, percent, signedPercent, dayLabel, monthTitle, shortMonthName, shortMonthTitle, monthOfYear } = MaxFormat;
  const { clearErrors, showErrors, clearFieldErrorOnInput, setBusy, parseNumber, numberText } = MaxForms;

  // 'incomes' or 'expenses': the page this is, and the API collection it shows.
  const kind = document.body.dataset.money === 'expenses' ? 'expenses' : 'incomes';
  const isIncomes = kind === 'incomes';

  const loadingView = document.getElementById('money-loading');
  const errorView = document.getElementById('money-error');
  const contentView = document.getElementById('money-content');
  const yearLabel = document.getElementById('year-label');
  const previousYearButton = document.getElementById('year-previous');
  const nextYearButton = document.getElementById('year-next');
  const yearFigures = document.getElementById('year-figures');
  const yearChart = MaxYearChart.create(document.getElementById('year-chart'), showMonth);
  const ratesStatus = document.getElementById('rates-status');
  const listHeading = document.getElementById('list-heading');
  const listStatus = document.getElementById('list-status');
  const listError = document.getElementById('list-error');
  const newButton = document.getElementById('new-button');
  const list = document.getElementById('money-list');
  const listEmpty = document.getElementById('list-empty');
  const form = document.getElementById(isIncomes ? 'income-form' : 'expense-form');
  // Expenses only (null on the incomes page).
  const copyButton = document.getElementById('copy-expenses');
  const frequencyButtons = [...document.querySelectorAll('[data-frequency]')];
  const paymentMonthField = document.getElementById('expense-payment-month-field');
  const paymentMonthSelect = document.getElementById('expense-payment-month');
  const paymentMonthHint = document.getElementById('expense-payment-month-hint');

  // { user, items }: the user and their incomes or expenses as the API answered, kept up
  // to date after each change.
  let data = null;
  let rates = null;
  // The amount of each month of the year shown (byMonth of MaxValuation's result).
  let monthAmounts = [];
  // 'none' (not needed or not asked yet), 'loading', 'failed', 'ready'
  let ratesState = 'none';
  let loading = false;
  // True while an income or expense is saved, deleted or copied: a pull to refresh does nothing then.
  let changing = false;
  const address = new URLSearchParams(location.search);
  let year = Number(address.get('year')) || currentYear();
  // Whether the form is open, and the item it changes (null: a new one).
  let formOpen = false;
  let editing = null;
  let frequency = 'monthly';
  let announcementTimer = null;

  // ==================== Navigation ====================

  function goToSignIn() {
    location.replace(SIGN_IN_PAGE);
  }

  // The year in the address, so a reload opens the page as it is.
  function saveAddress() {
    address.set('year', String(year));
    history.replaceState(null, '', '?' + address.toString());
  }

  function currentYear() {
    return Number(localToday().substring(0, 4));
  }

  function currentMonthNumber() {
    return Number(localToday().substring(5, 7));
  }

  // Monthly and yearly expenses repeat every year; a one-off one does not.
  function isRecurring(expense) {
    return expense.frequency !== 'once';
  }

  // ==================== Views ====================

  function element(tagName, className, text) {
    const node = document.createElement(tagName);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function showView(name) {
    loadingView.hidden = name !== 'loading';
    errorView.hidden = name !== 'error';
    contentView.hidden = name !== 'content';
  }

  function showLoadError(error) {
    document.getElementById('money-error-message').textContent = error.message;
    showView('error');
  }

  // error: why a refresh failed, or null to hide the message.
  function showRefreshError(error) {
    const message = document.getElementById('refresh-error');
    message.textContent = error ? translate('Could not refresh: {reason}', { reason: error.message }) : '';
    message.hidden = !error;
  }

  function announce(message) {
    clearTimeout(announcementTimer);
    listStatus.textContent = message;
    announcementTimer = setTimeout(() => {
      listStatus.textContent = '';
    }, ANNOUNCEMENT_SECONDS * 1000);
  }

  // message: what went wrong in the list (a copy that failed), or '' to hide it.
  function showListError(message) {
    listError.textContent = message;
    listError.hidden = !message;
  }

  // ==================== Rendering ====================

  function yearOf(item) {
    return isIncomes ? Number(item.month.substring(0, 4)) : item.year;
  }

  // The years the arrows reach: those with an income (or expense), this year and the next one.
  function yearRange() {
    const years = [currentYear(), currentYear() + 1, year, ...data.items.map(yearOf)];
    return { first: Math.min(...years), last: Math.max(...years) };
  }

  // What MaxValuation reads: the user and their incomes or expenses.
  function yearResult() {
    const valuationData = { user: data.user, [kind]: data.items };
    return isIncomes ? MaxValuation.buildIncomeYear(valuationData, year, rates, localToday()) : MaxValuation.buildExpenseYear(valuationData, year, rates);
  }

  function render() {
    if (!data) return;
    const mainCurrency = data.user.mainCurrency;
    MaxNavigation.showUser(data);
    document.title = (isIncomes ? translate('Incomes') : translate('Expenses')) + ' · Liberty Finance';

    const range = yearRange();
    yearLabel.textContent = String(year);
    previousYearButton.disabled = year <= range.first;
    nextYearButton.disabled = year >= range.last;

    const result = yearResult();
    renderFigures(result, mainCurrency);
    renderMonths(result, mainCurrency);
    renderRatesStatus(result);

    listHeading.textContent = isIncomes ? translate('Incomes {year}', { year }) : translate('Expenses {year}', { year });
    newButton.setAttribute('aria-expanded', String(formOpen && !editing));
    if (isIncomes) renderIncomes(result);
    else renderExpenses(result);
    form.hidden = !formOpen;
  }

  function changeText(change, mainCurrency) {
    if (!change) return '—';
    const amount = signedMoney(change.amount, mainCurrency, { cents: false });
    return change.percent == null ? amount : amount + ' (' + signedPercent(change.percent) + ')';
  }

  function renderFigures(result, mainCurrency) {
    const withoutCents = { cents: false };
    const previousYear = year - 1;
    let comparedWith = String(previousYear);
    if (isIncomes && result.comparedMonths < 12) {
      const lastMonth = shortMonthName(result.comparedMonths);
      comparedWith = (result.comparedMonths === 1 ? lastMonth : shortMonthName(1) + '–' + lastMonth) + ' ' + previousYear;
    }
    const figures = isIncomes
      ? [[translate('Total'), money(result.total, mainCurrency, withoutCents)], [translate('A Month'), money(result.perMonth, mainCurrency, withoutCents), translate('On average, over the months with an income')]]
      : [[translate('A Year'), money(result.total, mainCurrency, withoutCents)], [translate('A Month'), money(result.perMonth, mainCurrency, withoutCents), translate('On average: the year ÷ 12')]];
    figures.push([translate('vs {period}', { period: comparedWith }), changeText(result.change, mainCurrency)]);

    yearFigures.replaceChildren(
      ...figures.map(([label, value, hint], index) => {
        const figure = element('div', 'dashboard-figure');
        const term = element('dt', '', label);
        if (hint) term.title = hint;
        const description = element('dd', '', value);
        const isChange = index === figures.length - 1 && result.change;
        // Up is green for incomes and red for expenses; the sign says it in text too.
        if (isChange && Math.abs(result.change.amount) >= smallestShown(false)) {
          const isGood = (result.change.amount > 0) === isIncomes;
          description.classList.add(isGood ? 'amount-in' : 'amount-out');
        }
        figure.append(term, description);
        return figure;
      }),
    );
  }

  function renderMonths(result, mainCurrency) {
    monthAmounts = result.byMonth;
    document.getElementById('year-months').hidden = !(Math.max(...monthAmounts) > 0);
    const monthsPast = year < currentYear() ? 12 : year > currentYear() ? 0 : currentMonthNumber();
    const months = monthAmounts.map((amount, index) => MaxFormat.monthName(index + 1) + ' ' + money(amount, mainCurrency, { cents: false })).join(', ');
    yearChart.draw(monthAmounts, monthsPast, isIncomes ? translate('Incomes {year} by month: {months}', { year, months }) : translate('Expenses {year} by month: {months}', { year, months }));
    showMonth(null);
  }

  // The month pointed at in the chart (0 to 11); null: the highest one.
  function showMonth(index) {
    if (!data || !monthAmounts.length) return;
    const shown = index === null ? monthAmounts.indexOf(Math.max(...monthAmounts)) : index;
    document.getElementById('year-months-name').textContent = index === null ? translate('Highest: {month}', { month: monthTitle(shown + 1) }) : monthTitle(shown + 1);
    document.getElementById('year-months-amount').textContent = money(monthAmounts[shown], data.user.mainCurrency, { cents: false });
  }

  // Speaks up only when an amount in another currency counts 1:1.
  function renderRatesStatus(result) {
    let message = '';
    if (result.needsRates) {
      if (ratesState === 'loading' && !rates) message = translate('Loading exchange rates… Other currencies count 1:1 until then.');
      else if (!rates) message = translate('Exchange rates could not be loaded: other currencies count 1:1.');
      else if (result.missingRates.length) message = translate('No rate for {currencies}: counted 1:1.', { currencies: result.missingRates.join(', ') });
    }
    ratesStatus.textContent = message;
    ratesStatus.hidden = !message;
    ratesStatus.classList.toggle('dashboard-rates-warning', Boolean(message));
  }

  // A row of the list: a button, showing the content, that opens the form to change the item.
  function itemRow(item, className, ...content) {
    const row = element('li');
    const button = element('button', className);
    button.type = 'button';
    button.setAttribute('aria-controls', form.id);
    button.setAttribute('aria-expanded', String(formOpen && editing !== null && editing.id === item.id));
    button.append(...content);
    button.addEventListener('click', () => openForm(item));
    row.append(button);
    return row;
  }

  function withNotes(meta, notes) {
    return notes ? meta + ' · ' + notes : meta;
  }

  function renderIncomes(result) {
    list.replaceChildren(
      ...result.months.map((month) => {
        const group = element('li', 'income-month');
        const monthNumber = Number(month.month.substring(5, 7));
        const name = element('h3', 'income-month-name', shortMonthTitle(monthNumber));
        name.setAttribute('aria-label', monthTitle(monthNumber));
        const rows = element('ul', 'income-rows');
        rows.append(
          ...month.incomes.map((income) => {
            // Only the day: the month is beside it. A dash when the income has no day.
            const day = element('span', 'income-day', income.date ? String(Number(income.date.substring(8, 10))) : '–');
            const content = [day, element('span', 'income-source', income.source), element('span', 'income-amount', money(income.amount, income.currency))];
            if (income.notes) content.push(element('span', 'income-notes', income.notes));
            return itemRow(income, 'income-row', ...content);
          }),
        );
        // The total says something new only with several incomes, or one in another currency.
        if (month.incomes.length > 1 || month.incomes[0].currency !== result.mainCurrency) {
          const total = element('li', 'income-total');
          total.append(element('span', '', translate('Total')), element('span', '', money(month.total, result.mainCurrency)));
          rows.append(total);
        }
        group.append(name, rows);
        return group;
      }),
    );
    listEmpty.textContent = translate('No income recorded in {year}.', { year });
    listEmpty.hidden = result.months.length > 0;
  }

  function renderExpenses(result) {
    list.replaceChildren(
      ...result.expenses.map((expense) => {
        const paidIn = expense.paymentMonth ? monthTitle(expense.paymentMonth) : translate('Spread');
        const when = expense.frequency === 'monthly' ? translate('Monthly') : (isRecurring(expense) ? translate('Yearly') : translate('Once')) + ' · ' + paidIn;
        const text = element('span', 'money-row-text');
        text.append(element('span', 'money-row-name', expense.description), element('span', 'money-row-meta', withNotes(when, expense.notes)));
        // The amount, and how much of the year's plan it is; a line under them is as long.
        const amount = element('span', 'money-row-amount', money(expense.amount, expense.currency));
        const partOfYear = result.total > 0 ? expense.yearlyCost / result.total : 0;
        const share = element('span', 'money-row-share', percent(partOfYear * 100));
        share.title = translate('Of the year');
        if (partOfYear > 0) amount.append(share);
        const row = itemRow(expense, 'money-row money-row-shared', text, amount);
        row.firstChild.style.setProperty('--share', String(partOfYear));
        return row;
      }),
    );
    const standInYear = standInYearOf(year);
    listEmpty.textContent = standInYear ? translate('No expense planned for {year} yet: those of {planYear} count until you add one.', { year, planYear: standInYear }) : translate('No expense planned for {year}.', { year });
    listEmpty.hidden = result.expenses.length > 0;
    copyButton.hidden = !standInYear && !result.expenses.some(isRecurring);
    if (!changing) copyButton.textContent = standInYear ? translate('Copy from {year}', { year: standInYear }) : translate('Copy to {year}', { year: year + 1 });
  }

  // The year whose monthly and yearly expenses count for `someYear` while it has none of its own,
  // or null (always for the incomes).
  function standInYearOf(someYear) {
    const plan = MaxValuation.planFor(data.items, someYear);
    return !isIncomes && plan.planYear !== someYear && plan.expenses.length > 0 ? plan.planYear : null;
  }

  // ==================== Forms ====================

  function fillSelect(select, options) {
    select.replaceChildren(...options.map(([value, text]) => new Option(text, value)));
  }

  // A currency outside the list (stored by Luc, for example) is offered too, so it stays.
  function setCurrency(select, currency) {
    if (![...select.options].some((option) => option.value === currency)) select.add(new Option(currency, currency));
    select.value = currency;
  }

  // value: 'monthly', 'yearly' or 'once'; paymentMonth: the month to pick (1 to 12, or null for
  // none), or undefined to keep the one picked. PAID IN offers SPREAD OVER THE YEAR to yearly
  // expenses only: a one-off expense always has its month (this month when none was picked).
  function setFrequency(value, paymentMonth) {
    const picked = paymentMonth === undefined ? paymentMonthSelect.value : String(paymentMonth || '');
    frequency = value;
    frequencyButtons.forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.frequency === value)));
    paymentMonthField.hidden = value === 'monthly';
    const months = [];
    for (let monthNumber = 1; monthNumber <= 12; monthNumber++) months.push([String(monthNumber), monthTitle(monthNumber)]);
    fillSelect(paymentMonthSelect, value === 'yearly' ? [['', translate('Spread over the year')], ...months] : months);
    paymentMonthSelect.value = picked || (value === 'once' ? String(currentMonthNumber()) : '');
    paymentMonthHint.textContent = PAYMENT_MONTH_HINTS[value] || '';
  }

  // Sources already used, the latest first: the source field suggests them.
  function fillSources() {
    const sources = [];
    data.items
      .slice()
      .sort((first, second) => (second.date || second.month).localeCompare(first.date || first.month))
      .forEach((income) => {
        if (!sources.includes(income.source)) sources.push(income.source);
      });
    document.getElementById('income-sources').replaceChildren(...sources.map((source) => new Option(source)));
  }

  // A new income is dated today in the current year, else on 1 January of the year shown.
  function newIncomeDate() {
    return year === currentYear() ? localToday() : year + '-01-01';
  }

  // item: the one to change, or null for a new one.
  function openForm(item) {
    formOpen = true;
    editing = item || null;
    clearErrors(form);
    showListError('');
    if (isIncomes) form.querySelector('.profile-form-title').textContent = item ? translate('Edit Income') : translate('New Income');
    else form.querySelector('.profile-form-title').textContent = item ? translate('Edit Expense') : translate('New Expense');
    form.querySelector('[type="submit"]').textContent = item ? translate('Save') : translate('Add');
    form.querySelector('[data-delete]').hidden = !item;
    const fields = form.elements;
    setCurrency(fields.namedItem('currency'), item ? item.currency : data.user.mainCurrency);
    fields.namedItem('amount').value = item ? numberText(item.amount) : '';
    fields.namedItem('notes').value = item ? item.notes || '' : '';

    if (isIncomes) {
      fillSources();
      fields.namedItem('source').value = item ? item.source : '';
      fields.namedItem('date').value = item ? item.date || '' : newIncomeDate();
      // Luc can record an income for a month without its day: it keeps its month until a day is picked.
      const hint = document.getElementById('income-date-hint');
      hint.hidden = !(item && !item.date);
      if (item && !item.date) hint.textContent = translate('No day was recorded: it counts in {month} while the date stays empty.', { month: monthOfYear(item.month) });
    } else {
      fields.namedItem('description').value = item ? item.description : '';
      setFrequency(item ? item.frequency : 'monthly', item ? item.paymentMonth : null);
      const expenseYear = item ? item.year : year;
      const years = [];
      for (let offered = currentYear() + 1; offered >= currentYear() - PAST_YEARS; offered--) years.push(offered);
      if (!years.includes(expenseYear)) years.push(expenseYear);
      years.sort((first, second) => second - first);
      fillSelect(fields.namedItem('year'), years.map((offered) => [String(offered), String(offered)]));
      fields.namedItem('year').value = String(expenseYear);
    }

    render();
    form.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    // A new one: straight to typing. A change: no keyboard popping up over the form.
    if (!item) fields.namedItem(isIncomes ? 'source' : 'description').focus({ preventScroll: true });
  }

  function closeForm() {
    formOpen = false;
    editing = null;
    render();
  }

  // The amount typed (MaxForms.parseNumber()), or null when it is not one above 0.
  function parseAmount(text) {
    const amount = parseNumber(text, AMOUNT_DECIMALS);
    return amount > 0 ? amount : null;
  }

  // Shows the field messages and puts the cursor in the first field that has one.
  function refuse(fieldErrors) {
    showErrors(form, { message: translate('Please check the highlighted fields.'), fieldErrors });
    const first = Object.keys(fieldErrors)[0];
    form.elements.namedItem(first).focus();
  }

  function incomeFromForm() {
    const fields = form.elements;
    const date = fields.namedItem('date').value;
    const fieldErrors = {};
    const source = fields.namedItem('source').value.trim();
    const amount = parseAmount(fields.namedItem('amount').value);
    if (!source) fieldErrors.source = translate('Enter where the income comes from.');
    if (amount === null) fieldErrors.amount = translate('Enter an amount above 0, for example 1250.50.');
    if (!date && !(editing && !editing.date)) fieldErrors.date = translate('Pick the day the income came in.');
    if (Object.keys(fieldErrors).length) return { fieldErrors };
    const income = {
      month: date ? date.substring(0, 7) : editing.month,
      date: date || null,
      source,
      amount,
      currency: fields.namedItem('currency').value,
      notes: fields.namedItem('notes').value.trim(),
    };
    return { item: income, name: source };
  }

  function expenseFromForm() {
    const fields = form.elements;
    const fieldErrors = {};
    const description = fields.namedItem('description').value.trim();
    const amount = parseAmount(fields.namedItem('amount').value);
    const paymentMonth = frequency === 'monthly' ? null : Number(fields.namedItem('paymentmonth').value) || null;
    if (!description) fieldErrors.description = translate('Enter what the expense is for.');
    if (amount === null) fieldErrors.amount = translate('Enter an amount above 0, for example 1250.50.');
    if (frequency === 'once' && !paymentMonth) fieldErrors.paymentmonth = translate('Pick the month it is paid in.');
    if (Object.keys(fieldErrors).length) return { fieldErrors };
    const expense = {
      year: Number(fields.namedItem('year').value),
      description,
      amount,
      currency: fields.namedItem('currency').value,
      frequency,
      paymentMonth,
      notes: fields.namedItem('notes').value.trim(),
    };
    return { item: expense, name: description };
  }

  async function save() {
    if (changing) return;
    clearErrors(form);
    const { item, name, fieldErrors } = isIncomes ? incomeFromForm() : expenseFromForm();
    if (fieldErrors) return refuse(fieldErrors);

    const changed = editing;
    // The first expense of a year ends the count of those of the year before.
    const standInYear = isIncomes || (changed && changed.year === item.year) ? null : standInYearOf(item.year);
    const recurring = standInYear ? MaxValuation.planFor(data.items, item.year).expenses.filter((expense) => !(changed && expense.id === changed.id)) : [];
    const copiesToo =
      recurring.length > 0 &&
      confirm(
        translateCount(recurring.length, 'Copy the expense of {planYear} to {year} too?', 'Copy the {count} expenses of {planYear} to {year} too?', { planYear: standInYear, year: item.year }) +
          '\n\n' +
          translate('{year} has no plan yet, so those of {planYear} count for it. Once you add "{name}", only what is planned for {year} does.', { planYear: standInYear, year: item.year, name }),
      );
    changing = true;
    setBusy(form, true, translate('Saving…'));
    try {
      let saved;
      if (copiesToo) await addCopies(recurring, item.year);
      if (isIncomes) saved = changed ? await ApiClient.updateIncome(changed.id, item) : await ApiClient.createIncome(item);
      else saved = changed ? await ApiClient.updateExpense(changed.id, item) : await ApiClient.createExpense(item);
      const index = changed ? data.items.findIndex((existing) => existing.id === changed.id) : -1;
      if (index >= 0) data.items[index] = saved;
      else data.items.push(saved);
      // Saved in another year: show that year, where it is.
      if (yearOf(item) !== year) {
        year = yearOf(item);
        saveAddress();
      }
      closeForm();
      announce(changed ? translate('Saved: {name}.', { name }) : translate('Added: {name}.', { name }));
    } catch (error) {
      if (error.status === 401) return goToSignIn();
      showErrors(form, error);
    } finally {
      changing = false;
      setBusy(form, false);
    }
  }

  async function remove() {
    const item = editing;
    if (changing || !item) return;
    const question = isIncomes
      ? translate('Delete the income "{name}" of {time}?', { name: item.source, time: item.date ? dayLabel(item.date, localToday()) : monthOfYear(item.month) })
      : translate('Delete the expense "{name}" of {time}?', { name: item.description, time: item.year });
    if (!confirm(question + '\n\n' + translate('This cannot be undone.'))) return;

    const deleteButton = form.querySelector('[data-delete]');
    const idleText = deleteButton.textContent;
    changing = true;
    deleteButton.disabled = true;
    deleteButton.textContent = translate('Deleting…');
    try {
      await (isIncomes ? ApiClient.deleteIncome(item.id) : ApiClient.deleteExpense(item.id));
      forget(item.id);
    } catch (error) {
      if (error.status === 401) return goToSignIn();
      // Deleted meanwhile (on another device, for example): gone all the same.
      if (error.status === 404) forget(item.id);
      else showErrors(form, error);
    } finally {
      changing = false;
      deleteButton.disabled = false;
      deleteButton.textContent = idleText;
    }
  }

  function forget(id) {
    const index = data.items.findIndex((existing) => existing.id === id);
    const name = index >= 0 ? (isIncomes ? data.items[index].source : data.items[index].description) : '';
    if (index >= 0) data.items.splice(index, 1);
    closeForm();
    announce(translate('Deleted: {name}.', { name }));
  }

  // Adds a copy of each of these expenses to a year. An error says how many were copied before it.
  async function addCopies(expenses, targetYear) {
    let copied = 0;
    try {
      for (const expense of expenses) {
        data.items.push(await ApiClient.createExpense({ ...expense, year: targetYear }));
        copied += 1;
      }
    } catch (error) {
      error.message = translate('Copied {count} of {total}: {reason}', { count: copied, total: expenses.length, reason: error.message });
      throw error;
    }
  }

  // Adds a copy of each monthly and yearly expense of the year shown to the next year, or of the
  // year that stands in for it to the year shown, then shows the copies. One-off expenses stay
  // where they are.
  async function copyExpenses() {
    if (changing) return;
    const standInYear = standInYearOf(year);
    const sourceYear = standInYear || year;
    const targetYear = standInYear ? year : year + 1;
    const ofYear = data.items.filter((expense) => expense.year === sourceYear);
    const toCopy = ofYear.filter(isRecurring);
    const oneOffCount = ofYear.length - toCopy.length;
    const already = data.items.filter((expense) => expense.year === targetYear).length;
    let question = translateCount(toCopy.length, 'Copy the expense of {planYear} to {year}?', 'Copy the {count} expenses of {planYear} to {year}?', { planYear: sourceYear, year: targetYear });
    if (oneOffCount) question += '\n\n' + translateCount(oneOffCount, 'The one-off expense is not copied.', 'The {count} one-off expenses are not copied.');
    if (already) question += '\n\n' + translateCount(already, '{year} already has 1 expense: the copies are added next to it.', '{year} already has {count} expenses: the copies are added next to them.', { year: targetYear });
    if (!toCopy.length || !confirm(question)) return;

    changing = true;
    showListError('');
    copyButton.disabled = true;
    copyButton.textContent = translate('Copying…');
    try {
      await addCopies(toCopy, targetYear);
      year = targetYear;
      saveAddress();
      announce(translateCount(toCopy.length, '1 expense copied to {year}.', '{count} expenses copied to {year}.', { year: targetYear }));
    } catch (error) {
      if (error.status === 401) return goToSignIn();
      showListError(error.message);
    } finally {
      changing = false;
      copyButton.disabled = false;
      render();
    }
  }

  // ==================== Loading ====================

  async function loadRates() {
    ratesState = 'loading';
    render();
    rates = (await MaxMarket.load(localToday())) || rates;
    ratesState = rates ? 'ready' : 'failed';
    render();
  }

  async function start() {
    if (loading) return;
    if (!ApiClient.hasSession()) return goToSignIn();

    loading = true;
    if (!data) showView('loading');
    try {
      const loaded = await ApiClient.loadData([kind]);
      data = { user: loaded.user, items: loaded[kind] };

      // The item being changed: its form stays open with what was typed, unless it was
      // deleted meanwhile (on another device, for example).
      if (editing) {
        const current = data.items.find((item) => item.id === editing.id);
        if (current) editing = current;
        else {
          formOpen = false;
          editing = null;
        }
      }

      const saved = MaxMarket.savedRates();
      if (saved) rates = saved.rates;
      showRefreshError(null);
      saveAddress();
      render();
      showView('content');
      const needsRates = data.items.some((item) => item.currency !== data.user.mainCurrency);
      if (needsRates && !(saved && saved.isFresh)) await loadRates();
    } catch (error) {
      if (error.status === 401) return goToSignIn();
      // A refresh that failed keeps what is on screen and says why.
      if (data) showRefreshError(error);
      else showLoadError(error);
    } finally {
      loading = false;
    }
  }

  // ==================== Events ====================

  document.querySelectorAll('[data-currencies]').forEach((select) => fillSelect(select, CURRENCIES.map((code) => [code, code])));

  document.getElementById('money-retry').addEventListener('click', start);

  // The installed app has no browser pull to refresh: pulling the page down fetches the data again.
  MaxPullRefresh.enable({ refresh: start, isBusy: () => loading || changing });

  function stepYear(step) {
    if (!data) return;
    year += step;
    showListError('');
    saveAddress();
    render();
  }

  previousYearButton.addEventListener('click', () => stepYear(-1));
  nextYearButton.addEventListener('click', () => stepYear(1));

  newButton.addEventListener('click', () => {
    if (!data) return;
    if (formOpen && !editing) closeForm();
    else openForm(null);
  });

  if (copyButton) copyButton.addEventListener('click', copyExpenses);

  frequencyButtons.forEach((button) => button.addEventListener('click', () => setFrequency(button.dataset.frequency)));

  clearFieldErrorOnInput(form);
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    save();
  });
  form.querySelector('[data-cancel]').addEventListener('click', closeForm);
  form.querySelector('[data-delete]').addEventListener('click', remove);

  // Numbers written another way (js/preferences.js).
  MaxPreferences.onChange(() => {
    if (data) render();
  });

  start();
})();
