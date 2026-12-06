/* ===== Portfolios and Portfolio Detail pages =====
 *
 *   #portfolios              stat cards and one table row per portfolio
 *   #portfolio-detail?id=    stat cards, value chart, a side card by portfolio kind and one table row per account
 */

const PORTFOLIO_CHART_RANGES = [['1y', '1Y'], ['3y', '3Y'], ['5y', '5Y'], ['max', 'MAX']];

// Range of the portfolio detail value chart, kept while the app is open
let portfolioChartRange = 'max';

// ==================== HELPERS ====================

function colorWithAlpha(color, alpha) {
  if (color.startsWith('#')) {
    const { red, green, blue } = hexToRgb(color);
    return 'rgba(' + red + ',' + green + ',' + blue + ',' + alpha + ')';
  }
  return color.replace(/^rgb\(([^)]+)\)$/, 'rgba($1,' + alpha + ')');
}

function signedValueClass(value) {
  return value >= 0 ? 'value-positive' : 'value-negative';
}

function percentOrDash(percent) {
  return percent == null ? '&mdash;' : signedPercent(percent, 2);
}

// "+CHF 1,200.00 (+4.10%)" colored by sign; no percentage when it is null, a dash when there
// is no result (none, or a value-only account's null profit or loss)
function profitLossResultHtml(result, currency) {
  if (!result || result.profitLoss == null) return '<span class="ledger-dash">&mdash;</span>';
  return '<span class="' + signedValueClass(result.profitLoss) + '"><span class="ledger-amount">' + signedCurrency(result.profitLoss, currency) + '</span>' +
    (result.percent == null ? '' : ' <span class="ledger-percent">(' + signedPercent(result.percent, 2) + ')</span>') + '</span>';
}

// Result of the last 12 months of the performance accounts (see isPerformanceAccount()); null when none is
function lastYearResult(context, accounts) {
  const accountIds = new Set(accounts.filter(isPerformanceAccount).map(account => account.id));
  if (accountIds.size === 0) return null;
  const yearAgo = String(Number(context.today.substring(0, 4)) - 1) + context.today.substring(4);
  return context.performanceSince(accountIds, yearAgo, context.replayBalances(accountIds, () => {}));
}

// One account's figures, in its own currency and in the main currency at today's rate.
// Value-only accounts have no cost basis: their cost, profit or loss and return are null.
function portfolioAccountFigures(context, account, color) {
  const rate = context.rateToMain(account.currency, context.today);
  const value = context.accountValue(account);
  const cost = context.accountCostBasis(account);
  const profitLoss = cost == null ? null : value - cost;
  return {
    account,
    color,
    currency: account.currency || 'CHF',
    value,
    cost,
    profitLoss,
    percent: cost ? (profitLoss / cost) * 100 : null,
    valueInMain: value * rate,
    costInMain: cost == null ? null : cost * rate,
    profitLossInMain: profitLoss == null ? null : profitLoss * rate,
    yearResult: lastYearResult(context, [account]),
    series: context.monthlyValues(new Set([account.id])),
  };
}

// Input and unrealized P&L of some accounts' figures in the main currency, leaving out
// value-only accounts: their value is not the user's input, their growth no gain
function portfolioCountedResult(accountFigures) {
  const counted = accountFigures.filter(figures => figures.costInMain != null);
  const cost = counted.reduce((sum, figures) => sum + figures.costInMain, 0);
  const profitLoss = counted.reduce((sum, figures) => sum + figures.profitLossInMain, 0);
  return { cost, profitLoss, percent: cost !== 0 ? (profitLoss / cost) * 100 : null };
}

// Every portfolio with its accounts' figures, its totals in the main currency and its
// share of all portfolios. Accounts get shades of their portfolio's color.
function portfolioSummaries(context, portfolios) {
  const palette = chartPalette();
  const summaries = portfolios.map((portfolio, portfolioIndex) => {
    const color = palette[portfolioIndex % palette.length];
    const portfolioAccounts = context.accounts.filter(account => Number(account.portfolioId) === Number(portfolio.id));
    const accounts = portfolioAccounts.map((account, accountIndex) => {
      const tint = portfolioAccounts.length === 1 ? 0 : -0.3 + 0.6 * (accountIndex / (portfolioAccounts.length - 1));
      return portfolioAccountFigures(context, account, tintColor(color, tint));
    });
    const value = accounts.reduce((sum, figures) => sum + figures.valueInMain, 0);
    const { cost, profitLoss, percent } = portfolioCountedResult(accounts);
    accounts.forEach(figures => { figures.shareOfPortfolio = value > 0 ? (Math.max(figures.valueInMain, 0) / value) * 100 : 0; });
    return {
      portfolio,
      id: Number(portfolio.id),
      name: portfolio.name,
      description: portfolio.description || '',
      color,
      accounts,
      value,
      cost,
      profitLoss,
      percent,
      yearResult: lastYearResult(context, portfolioAccounts),
      series: context.monthlyValues(new Set(portfolioAccounts.map(account => account.id))),
    };
  });
  const total = summaries.reduce((sum, summary) => sum + Math.max(summary.value, 0), 0);
  summaries.forEach(summary => { summary.share = total > 0 ? (Math.max(summary.value, 0) / total) * 100 : 0; });
  return summaries;
}

// Type badge, custodian, currency and, for metals and asset accounts, what is held
function accountMetaHtml(context, account, custodianNames) {
  const accountType = account.accountType || ACCOUNT_TYPE.investment;
  let extra = '';
  if (account.accountType === ACCOUNT_TYPE.preciousMetal && account.quantity) {
    const spotPrice = metalSpotPerGram(context.marketRates, account.metalType, account.currency || 'CHF', context.today);
    const shownPrice = spotPrice != null ? spotPrice : (account.pricePerGram || 0);
    extra = ' &middot; ' + escapeHtml(account.quantity) + 'g ' + escapeHtml(account.metalType || '') + ' @ ' + formatCurrency(shownPrice, account.currency) + '/g';
  } else if (isAssetAccount(account)) {
    const heldCount = (context.assetsByAccount[account.id] || []).filter(asset => !asset.sold).length;
    extra = ' &middot; ' + pluralize(heldCount, 'ASSET');
  }
  return '<span class="type-badge type-' + escapeHtml(accountType.replace(/\s+/g, '-').toLowerCase()) + '">' + escapeHtml(accountType) + '</span>' +
    ' &middot; ' + escapeHtml(custodianNames[account.custodianId] || '—') + ' &middot; ' + escapeHtml(account.currency || 'CHF') + extra +
    (isValueOnlyAccount(account) ? ' &middot; VALUE ONLY' : '');
}

// Share bar with its percentage
function shareBarHtml(share, color) {
  return '<span class="ledger-share"><span class="ledger-share-track"><span class="ledger-share-fill" style="display:block;width:' +
    share.toFixed(1) + '%;background:' + color + '"></span></span><span class="ledger-share-text">' + share.toFixed(1) + '%</span></span>';
}

// Inline SVG line of the last `months` month-end values; a dash when there are fewer than two.
// The vertical scale covers at least 5% of the largest value, so a move of a few francs
// (an exchange rate tick on a cash account) stays a near-flat line instead of a cliff.
function sparklineSvg(totals, color, months = 13, width = 120, height = 32) {
  const values = Object.keys(totals).sort().slice(-months).map(month => totals[month]);
  if (values.length < 2) return '<span class="ledger-dash">&mdash;</span>';
  const lowest = Math.min(...values);
  const highest = Math.max(...values);
  const span = Math.max(highest - lowest, 0.05 * Math.max(Math.abs(highest), Math.abs(lowest))) || 1;
  const minimum = lowest - (span - (highest - lowest)) / 2;
  const padding = 2;
  const points = values.map((value, index) => {
    const x = padding + (index / (values.length - 1)) * (width - 2 * padding);
    const y = height - padding - ((value - minimum) / span) * (height - 2 * padding);
    return x.toFixed(1) + ',' + y.toFixed(1);
  }).join(' ');
  const area = padding + ',' + (height - padding) + ' ' + points + ' ' + (width - padding) + ',' + (height - padding);
  return '<svg class="sparkline" viewBox="0 0 ' + width + ' ' + height + '" preserveAspectRatio="none" aria-hidden="true">' +
    '<polygon points="' + area + '" fill="' + colorWithAlpha(color, 0.12) + '" />' +
    '<polyline points="' + points + '" fill="none" stroke="' + color + '" stroke-width="1.5" vector-effect="non-scaling-stroke" />' +
    '</svg>';
}

// Include flags as chips; a click switches the flag without opening the account.
// A value-only account is never in performance: its PERF chip stays off and locked.
function flagChipsHtml(account) {
  const accountId = Number(account.id);
  const chip = (label, title, field, isOn) =>
    '<button type="button" class="flag-chip' + (isOn ? ' on' : '') + '" title="' + title + '"' +
    ' onclick="Pages._toggleFlagChip(event, ' + accountId + ', \'' + field + '\', this)">' + label + '</button>';
  const performanceChip = isValueOnlyAccount(account)
    ? '<button type="button" class="flag-chip" disabled title="Value only: never in performance" onclick="event.stopPropagation()">PERF</button>'
    : chip('PERF', 'Include in Performance', 'trackPerformance', account.trackPerformance !== false);
  return '<span class="flag-chips">' +
    chip('NW', 'Include in Net Worth', 'includeInNetWorth', account.includeInNetWorth !== false) +
    chip('LIQ', 'Include in Liquid Net Worth', 'includeInLiquidNetWorth', account.includeInLiquidNetWorth !== false) +
    performanceChip +
    '</span>';
}

// Stat cards in a grid row, as on the account page: per tile a label, a headline figure
// and a line of context under it
function statCardsHtml(items) {
  return items.map(item => '<div class="col-sm-6 col-lg"><div class="stat-card"><span class="stat-label">' + item.label + '</span>' +
    '<span class="stat-value">' + item.valueHtml + '</span>' +
    (item.noteHtml ? '<span class="stat-note">' + item.noteHtml + '</span>' : '') + '</div></div>').join('');
}

// Change in value over the last 12 months (since the end of the month before this one,
// a year ago: 30 Nov 2025 on 3 Dec 2026), split into the money added (deposits minus
// withdrawals), the gain (markets, interest, exchange rates) and the change of value-only
// accounts, which is neither. Accounts started later count from zero.
function lastYearChange(context, accountIds) {
  const series = context.monthlyValues(accountIds);
  const months = Object.keys(series.totals).sort();
  if (months.length === 0) return null;
  const [year, monthNumber] = context.today.substring(0, 7).split('-').map(Number);
  const startMonth = new Date(Date.UTC(year - 1, monthNumber - 2, 1)).toISOString().substring(0, 7);
  const startValue = series.totals[startMonth] || 0;
  const endValue = series.totals[months[months.length - 1]];
  const monthsInPeriod = months.filter(month => month > startMonth);
  const capitalAdded = monthsInPeriod.reduce((sum, month) => sum + series.results[month].capitalAdded, 0);
  const valueOnlyChange = monthsInPeriod.reduce((sum, month) => sum + series.results[month].valueOnlyChange, 0);
  return { startMonth, change: endValue - startValue, capitalAdded, valueOnlyChange, gain: endValue - startValue - capitalAdded - valueOnlyChange };
}

// Return per year since tracking began, time-weighted: every month's return chained, so
// money added never counts as return. Below 12 months: the return of the whole period.
function returnPerYear(context, accountIds) {
  const results = context.monthlyValues(accountIds).results;
  const months = Object.keys(results).sort();
  if (months.length === 0) return null;
  const growth = months.reduce((product, month) => product * (1 + results[month].percent / 100), 1);
  if (growth <= 0) return null;
  const isAnnualized = months.length >= 12;
  return { firstMonth: months[0], isAnnualized, percent: ((isAnnualized ? Math.pow(growth, 12 / months.length) : growth) - 1) * 100 };
}

// Risk and consistency of a portfolio, for the side card of its detail page.
//
// `returns` come from `performanceSeries`, the monthlyValues() of the accounts counted in
// performance (null when there are none): only months that start with a value have a
// return. Best, worst, months up and volatility take whole months only, so the month in
// progress is left out. The biggest drop and the distance from the peak chain every
// month's return, the month in progress too, so money added never hides a fall.
//
// `money` comes from `portfolioResults`, the monthlyValues().results of the whole
// portfolio: every whole month after the opening one, whose capital is the opening balance.
function riskAndConsistency(performanceSeries, portfolioResults, today) {
  const currentMonth = today.substring(0, 7);
  const moneyMonths = Object.keys(portfolioResults).sort().slice(1).filter(month => month < currentMonth);
  const capitalAdded = moneyMonths.map(month => portfolioResults[month].capitalAdded);
  const money = {
    monthCount: moneyMonths.length,
    firstMonth: moneyMonths[0] || null,
    addedPerMonth: moneyMonths.length ? capitalAdded.reduce((sum, amount) => sum + amount, 0) / moneyMonths.length : null,
    monthsWithMoneyAdded: capitalAdded.filter(amount => amount > 0).length,
  };
  if (!performanceSeries) return { returns: null, money };

  const { totals, results } = performanceSeries;
  const months = Object.keys(results).sort();
  const returnMonths = months.filter((month, index) => index > 0 && totals[months[index - 1]] > 0);
  if (returnMonths.length === 0) return { returns: null, money };

  const wholeMonths = returnMonths.filter(month => month < currentMonth);
  const percents = wholeMonths.map(month => results[month].percent);
  const monthOf = index => (index < 0 ? null : { month: wholeMonths[index], percent: percents[index] });
  const best = monthOf(percents.indexOf(Math.max(...percents)));
  const worst = monthOf(percents.indexOf(Math.min(...percents)));

  // Spread of the monthly returns (sample standard deviation), scaled to a year
  let volatility = null;
  if (percents.length >= 12) {
    const mean = percents.reduce((sum, percent) => sum + percent, 0) / percents.length;
    const variance = percents.reduce((sum, percent) => sum + (percent - mean) ** 2, 0) / (percents.length - 1);
    volatility = Math.sqrt(variance) * Math.sqrt(12);
  }

  // Growth of 1 at the end of each month; a peak is the highest month-end so far,
  // starting from the month before the first return
  let growth = 1;
  let peak = 1;
  let peakMonth = months[months.indexOf(returnMonths[0]) - 1];
  let biggestDrop = null;
  returnMonths.forEach(month => {
    growth *= 1 + results[month].percent / 100;
    if (growth >= peak) {
      if (biggestDrop && biggestDrop.peakMonth === peakMonth && !biggestDrop.recoveredMonth) biggestDrop.recoveredMonth = month;
      peak = growth;
      peakMonth = month;
      return;
    }
    const percent = (growth / peak - 1) * 100;
    if (!biggestDrop || percent < biggestDrop.percent) biggestDrop = { percent, peakMonth, troughMonth: month, recoveredMonth: null };
  });

  return {
    returns: {
      monthCount: wholeMonths.length,
      firstMonth: wholeMonths[0] || null,
      best,
      worst,
      monthsUp: percents.filter(percent => percent > 0).length,
      volatility,
      biggestDrop,
      fromPeak: { percent: (growth / peak - 1) * 100, peakMonth },
    },
    money,
  };
}

// The kind of a portfolio (with at least one account), from its accounts' types. It picks
// the side card of the detail page.
//   cash        every account a cash account
//   property    every account real estate or a tangible asset
//   investment  every account an investment, a retirement fund or a precious metal
//   mixed       anything else
const PORTFOLIO_KIND = { investment: 'investment', cash: 'cash', property: 'property', mixed: 'mixed' };
const INVESTMENT_ACCOUNT_TYPES = [ACCOUNT_TYPE.investment, ACCOUNT_TYPE.retirement, ACCOUNT_TYPE.preciousMetal];

function portfolioKind(accounts) {
  const typeOf = account => account.accountType || ACCOUNT_TYPE.investment;
  if (accounts.every(account => typeOf(account) === ACCOUNT_TYPE.cash)) return PORTFOLIO_KIND.cash;
  if (accounts.every(isAssetAccount)) return PORTFOLIO_KIND.property;
  if (accounts.every(account => INVESTMENT_ACCOUNT_TYPES.includes(typeOf(account)))) return PORTFOLIO_KIND.investment;
  return PORTFOLIO_KIND.mixed;
}

// Average spending per month in the main currency, from the expenses of the latest year
// up to today's that has any (the latest of all when every year is ahead): a monthly
// expense counts once, a yearly one a twelfth. Null without expenses.
// `rateOf(expense)` converts an expense's amount into the main currency.
function monthlySpending(expenses, today, rateOf) {
  const currentYear = today.substring(0, 4);
  const years = [...new Set(expenses.map(expense => String(expense.year || '')).filter(Boolean))].sort();
  const year = years.filter(candidate => candidate <= currentYear).pop() || years.pop();
  if (!year) return null;
  const perMonth = expenses
    .filter(expense => String(expense.year) === year)
    .reduce((sum, expense) => sum + ((expense.amount || 0) * rateOf(expense)) / (expense.type === 'monthly' ? 1 : 12), 0);
  return { year, perMonth };
}

// Lowest month-end value of the last 12 months of monthlyValues() totals; this month counts
// with today's value
function lowestInLastYear(totals) {
  const months = Object.keys(totals).sort().slice(-12);
  if (months.length === 0) return null;
  const month = months.reduce((lowest, candidate) => (totals[candidate] < totals[lowest] ? candidate : lowest));
  return { month, value: totals[month] };
}

// Equity of the assets held today, in the main currency, owned share only: market value,
// mortgage owed now and when the asset was bought, and the price paid.
// `rateOf(asset)` converts an asset's currency into the main currency.
function propertyEquity(assets, today, rateOf) {
  // The mortgage entered at purchase; without one, the first mortgage balance recorded
  const mortgageAtStart = asset => {
    if (!isRealEstateAsset(asset)) return 0;
    const entered = parseFloat(asset.debt);
    if (!isNaN(entered)) return entered;
    const first = (asset.mortgageBalances || []).filter(entry => entry && entry.date).sort(compareByDate)[0];
    return first ? parseFloat(first.amount) || 0 : 0;
  };
  const held = assets.filter(asset => !isAssetSoldOn(asset, today) && !(asset.purchaseDate && asset.purchaseDate > today));
  const totals = held.reduce((sum, asset) => {
    const factor = assetOwnershipShare(asset) * rateOf(asset);
    sum.marketValue += assetFullValue(asset, today) * factor;
    sum.mortgage += assetMortgage(asset, today) * factor;
    sum.mortgageAtStart += mortgageAtStart(asset) * factor;
    sum.purchaseValue += assetCostValue(asset) * factor;
    return sum;
  }, { marketValue: 0, mortgage: 0, mortgageAtStart: 0, purchaseValue: 0 });
  return {
    assetCount: held.length,
    ...totals,
    equity: totals.marketValue - totals.mortgage,
    loanToValue: totals.marketValue > 0 ? (totals.mortgage / totals.marketValue) * 100 : null,
    paidDown: totals.mortgageAtStart - totals.mortgage,
    valueChange: totals.marketValue - totals.purchaseValue,
  };
}

// Shares of a portfolio's value by account type and by currency, biggest first.
// An account worth less than nothing counts as nothing. `accountFigures` come from
// portfolioAccountFigures().
function portfolioExposure(accountFigures) {
  const groupBy = keyOf => {
    const values = {};
    accountFigures.forEach(figures => {
      const key = keyOf(figures);
      values[key] = (values[key] || 0) + Math.max(figures.valueInMain, 0);
    });
    const total = Object.values(values).reduce((sum, value) => sum + value, 0);
    return Object.keys(values)
      .map(key => ({ key, value: values[key], share: total > 0 ? (values[key] / total) * 100 : 0 }))
      .sort((first, second) => second.value - first.value);
  };
  return {
    byType: groupBy(figures => figures.account.accountType || ACCOUNT_TYPE.investment),
    byCurrency: groupBy(figures => figures.currency),
  };
}

// An amount without cents, "CHF 12,257", for narrow cards
function wholeCurrency(amount, currencyCode) {
  const rounded = Math.round(amount) || 0;
  const currencyInfo = CURRENCIES.find(currency => currency.code === currencyCode) || CURRENCIES[0];
  return currencyInfo.symbol + (currencyCode === 'JPY' ? '' : ' ') + rounded.toLocaleString(undefined, { maximumFractionDigits: 0 });
}

// A signed amount without cents, "+CHF 12,257", for narrow tables
function wholeSignedCurrency(amount, currencyCode) {
  return ((Math.round(amount) || 0) >= 0 ? '+' : '') + wholeCurrency(amount, currencyCode);
}

// ==================== SIDE CARD ====================
// The card next to the value chart of the detail page; its content follows the portfolio's
// kind. Each builder returns the card's title and body.

function upperMonthLabel(month) {
  return shortMonthLabel(month).toUpperCase();
}

// One figure: its label and a note on the left, its value on the right
function sideRowHtml(label, noteHtml, valueHtml, valueClass) {
  return '<div class="side-row">' +
    '<div><div class="side-label">' + label + '</div>' + (noteHtml ? '<div class="ledger-subtext">' + noteHtml + '</div>' : '') + '</div>' +
    '<div class="side-value' + (valueClass ? ' ' + valueClass : '') + '">' + valueHtml + '</div></div>';
}

// Average money added per whole month, from riskAndConsistency().money
function addedPerMonthRowHtml(money, mainCurrency) {
  if (money.monthCount === 0) return sideRowHtml('ADDED PER MONTH', 'NOT A WHOLE MONTH YET', '&mdash;');
  const since = ' SINCE ' + upperMonthLabel(money.firstMonth);
  return sideRowHtml('ADDED PER MONTH',
    money.monthsWithMoneyAdded === 0 ? 'NONE' + since : 'IN ' + money.monthsWithMoneyAdded + ' OF ' + pluralize(money.monthCount, 'MONTH') + since,
    Math.round(money.addedPerMonth) === 0 ? '&mdash;' : wholeSignedCurrency(money.addedPerMonth, mainCurrency));
}

// Investment: how the returns behaved, from riskAndConsistency()
function riskCard(risk, mainCurrency) {
  const title = 'RISK AND CONSISTENCY';
  const { returns, money } = risk;
  if (money.monthCount === 0) return { title, html: '<div class="empty-state">NOT A WHOLE MONTH OF HISTORY YET</div>' };
  if (!returns) return { title, html: sideRowHtml('RETURN', 'NO ACCOUNT INCLUDED IN PERFORMANCE', '&mdash;') + addedPerMonthRowHtml(money, mainCurrency) };

  const monthRow = (label, entry) => (entry
    ? sideRowHtml(label, upperMonthLabel(entry.month), signedPercent(entry.percent, 1), signedValueClass(entry.percent))
    : sideRowHtml(label, '', '&mdash;'));
  const drop = returns.biggestDrop;
  const fromPeak = returns.fromPeak;
  return {
    title,
    html: [
      monthRow('BEST MONTH', returns.best),
      monthRow('WORST MONTH', returns.worst),
      sideRowHtml('MONTHS UP', returns.monthCount ? Math.round((returns.monthsUp / returns.monthCount) * 100) + '% SINCE ' + upperMonthLabel(returns.firstMonth) : '',
        returns.monthCount ? returns.monthsUp + ' OF ' + returns.monthCount : '&mdash;'),
      !drop
        ? sideRowHtml('BIGGEST DROP', 'NO FALL YET', '&mdash;')
        : sideRowHtml('BIGGEST DROP',
          upperMonthLabel(drop.peakMonth) + ' &ndash; ' + upperMonthLabel(drop.troughMonth) + ', ' +
            (drop.recoveredMonth ? 'BACK BY ' + upperMonthLabel(drop.recoveredMonth) : 'NOT BACK YET'),
          signedPercent(drop.percent, 1), 'value-negative'),
      fromPeak.percent >= 0
        ? sideRowHtml('FROM PEAK', 'NEW HIGH IN ' + upperMonthLabel(fromPeak.peakMonth), 'AT PEAK', 'value-positive')
        : sideRowHtml('FROM PEAK', 'PEAK IN ' + upperMonthLabel(fromPeak.peakMonth), signedPercent(fromPeak.percent, 1), 'value-negative'),
      sideRowHtml('VOLATILITY', returns.volatility == null ? 'AFTER 12 MONTHS' : 'SWING OF MONTHLY RETURNS, PER YEAR',
        returns.volatility == null ? '&mdash;' : returns.volatility.toFixed(1) + '%'),
      addedPerMonthRowHtml(money, mainCurrency),
    ].join(''),
  };
}

// Cash: how many months of spending the money would last, from monthlySpending()
function safetyBufferCard(value, spending, lowest, money, mainCurrency) {
  const hasSpending = !!spending && spending.perMonth > 0;
  const monthsCovered = amount => (amount / spending.perMonth).toFixed(1);
  return {
    title: 'SAFETY BUFFER',
    html: [
      hasSpending
        ? sideRowHtml('MONTHS COVERED', 'AT ' + wholeCurrency(spending.perMonth, mainCurrency) + ' SPENT A MONTH', monthsCovered(value))
        : sideRowHtml('MONTHS COVERED', 'ADD EXPENSES TO SEE IT', '&mdash;'),
      hasSpending
        ? sideRowHtml('SPENDING PER MONTH', 'FROM ' + spending.year + ' EXPENSES', wholeCurrency(spending.perMonth, mainCurrency))
        : sideRowHtml('SPENDING PER MONTH', 'NO EXPENSES YET', '&mdash;'),
      lowest
        ? sideRowHtml('LOWEST IN 12 MONTHS', upperMonthLabel(lowest.month) + (hasSpending ? ', ' + monthsCovered(lowest.value) + ' MONTHS COVERED' : ''),
          wholeCurrency(lowest.value, mainCurrency))
        : sideRowHtml('LOWEST IN 12 MONTHS', 'NO HISTORY YET', '&mdash;'),
      addedPerMonthRowHtml(money, mainCurrency),
    ].join(''),
  };
}

// Property: what is owned against what is owed, from propertyEquity(). No money added per
// month: buying an asset would count as money added in the month it was bought.
function equityCard(equity, mainCurrency) {
  const title = 'EQUITY';
  if (equity.assetCount === 0) return { title, html: '<div class="empty-state">NO ASSETS HELD</div>' };
  const hasMortgage = equity.mortgage > 0;
  return {
    title,
    html: [
      sideRowHtml('MARKET VALUE', pluralize(equity.assetCount, 'ASSET') + ', OWNED SHARE', wholeCurrency(equity.marketValue, mainCurrency)),
      hasMortgage
        ? sideRowHtml('MORTGAGE', 'LOAN TO VALUE ' + equity.loanToValue.toFixed(1) + '%', wholeCurrency(equity.mortgage, mainCurrency), 'value-negative')
        : sideRowHtml('MORTGAGE', 'NONE', '&mdash;'),
      sideRowHtml('EQUITY', equity.marketValue > 0 ? ((equity.equity / equity.marketValue) * 100).toFixed(1) + '% OF MARKET VALUE' : '',
        wholeCurrency(equity.equity, mainCurrency)),
      equity.mortgageAtStart > 0
        ? sideRowHtml('MORTGAGE PAID DOWN', 'OF ' + wholeCurrency(equity.mortgageAtStart, mainCurrency) + ' AT PURCHASE',
          wholeSignedCurrency(equity.paidDown, mainCurrency), signedValueClass(equity.paidDown))
        : '',
      sideRowHtml('VALUE CHANGE',
        equity.purchaseValue > 0 ? signedPercent((equity.valueChange / equity.purchaseValue) * 100, 1) + ' ON ' + wholeCurrency(equity.purchaseValue, mainCurrency) + ' PAID' : 'SINCE PURCHASE',
        wholeSignedCurrency(equity.valueChange, mainCurrency), signedValueClass(equity.valueChange)),
    ].join(''),
  };
}

// Mixed: where the value sits, by account type and by currency, from portfolioExposure()
function exposureCard(exposure, mainCurrency) {
  const palette = chartPalette();
  const section = (label, groups) =>
    '<div class="side-section"><div class="side-label">' + label + '</div><div class="exposure-bar">' +
    groups.map((group, index) => '<span style="width:' + group.share.toFixed(2) + '%;background:' + palette[index % palette.length] + '"></span>').join('') +
    '</div></div>' +
    groups.map((group, index) => '<div class="side-row exposure-row"><div class="ledger-dotted"><span class="ledger-dot" style="background:' + palette[index % palette.length] + '"></span>' +
      '<div><div class="side-label">' + escapeHtml(group.key.toUpperCase()) + '</div><div class="ledger-subtext">' + wholeCurrency(group.value, mainCurrency) + '</div></div></div>' +
      '<div class="side-value">' + group.share.toFixed(1) + '%</div></div>').join('');
  return { title: 'EXPOSURE', html: section('BY ACCOUNT TYPE', exposure.byType) + section('BY CURRENCY', exposure.byCurrency) };
}

// The stat card tiles of a set of accounts (all portfolios, or one), by name: each
// tile a headline and a line of context. Each page picks its tiles and their order.
// `accountFigures` come from portfolioAccountFigures().
function summaryTiles(context, accountFigures, totalNoteHtml) {
  const mainCurrency = context.mainCurrency;
  const accounts = accountFigures.map(figures => figures.account);
  const value = accountFigures.reduce((sum, figures) => sum + figures.valueInMain, 0);
  const { cost, profitLoss } = portfolioCountedResult(accountFigures);
  const percentOfValue = amount => (value > 0 ? (amount / value) * 100 : 0).toFixed(1) + '%';
  const monthName = month => shortMonthLabel(month).toUpperCase();

  const yearChange = lastYearChange(context, new Set(accounts.map(account => account.id)));
  const changeTile = {
    label: 'CHANGE IN 12 MONTHS',
    valueHtml: yearChange ? '<span class="' + signedValueClass(yearChange.change) + '">' + signedCurrency(yearChange.change, mainCurrency) + '</span>' : '&mdash;',
    noteHtml: !yearChange ? 'NO HISTORY YET'
      : 'ADDED ' + signedCurrency(yearChange.capitalAdded, mainCurrency) + '<br>GAIN ' + signedCurrency(yearChange.gain, mainCurrency),
  };

  const performanceAccounts = accounts.filter(isPerformanceAccount);
  const yearResult = lastYearResult(context, performanceAccounts);
  const perYear = performanceAccounts.length ? returnPerYear(context, new Set(performanceAccounts.map(account => account.id))) : null;
  const returnTile = {
    label: 'RETURN, 12 MONTHS',
    valueHtml: yearResult ? '<span class="' + signedValueClass(yearResult.percent) + '">' + signedPercent(yearResult.percent, 2) + '</span>' : '&mdash;',
    noteHtml: !yearResult ? 'NO ACCOUNT IN PERFORMANCE'
      : !perYear ? ''
      : signedPercent(perYear.percent, 1) + (perYear.isAnnualized ? ' PER YEAR' : '') + ' SINCE ' + monthName(perYear.firstMonth),
  };

  const liquid = accountFigures.filter(figures => context.isLiquidAccount(figures.account)).reduce((sum, figures) => sum + figures.valueInMain, 0);

  return {
    total: { label: 'TOTAL VALUE', valueHtml: formatCurrency(value, mainCurrency), noteHtml: totalNoteHtml },
    change: changeTile,
    return: returnTile,
    profitLoss: {
      label: 'UNREALIZED P&amp;L',
      valueHtml: '<span class="' + signedValueClass(profitLoss) + '">' + signedCurrency(profitLoss, mainCurrency) + '</span>',
      noteHtml: (cost !== 0 ? signedPercent((profitLoss / cost) * 100, 2) + ' ON<br>' : '') + formatCurrency(cost, mainCurrency) + ' PUT IN',
    },
    liquid: {
      label: 'LIQUID VALUE',
      valueHtml: formatCurrency(liquid, mainCurrency),
      noteHtml: percentOfValue(liquid) + ' OF TOTAL',
    },
  };
}

// Range buttons of the value chart; a click redraws only the chart
function chartRangeButtons(containerId, onChange) {
  const container = document.getElementById(containerId);
  container.innerHTML = PORTFOLIO_CHART_RANGES.map(([range, label]) =>
    '<span class="perf-btn' + (range === portfolioChartRange ? ' active' : '') + '" data-range="' + range + '">' + label + '</span>').join('');
  container.querySelectorAll('.perf-btn').forEach(button => {
    button.onclick = () => {
      portfolioChartRange = button.dataset.range;
      container.querySelectorAll('.perf-btn').forEach(other => other.classList.toggle('active', other === button));
      onChange();
    };
  });
}

// The months of a series, oldest first, cut to the last `range` years ('max': all)
function chartMonths(totals, range) {
  const sorted = Object.keys(totals).sort();
  if (range === 'max' || sorted.length === 0) return sorted;
  const lastMonth = sorted[sorted.length - 1];
  const cutoffMonth = String(Number(lastMonth.substring(0, 4)) - parseInt(range, 10)) + lastMonth.substring(4);
  return sorted.filter(month => month >= cutoffMonth);
}

// Month-end value line with the money put in so far as a dashed line
function valueOverTimeChart(chartKey, canvas, series, color, range, mainCurrency) {
  if (App._charts[chartKey]) {
    try { App._charts[chartKey].destroy(); } catch (error) { /* already destroyed */ }
    delete App._charts[chartKey];
  }
  const months = chartMonths(series.totals, range);
  const points = months.map(month => ({ month, value: series.totals[month] }));
  const breakdown = valueBreakdown(points, series.results);
  const ticks = { color: '#888', font: { size: 12, family: CHART_FONT } };
  App._charts[chartKey] = new Chart(canvas.getContext('2d'), {
    type: 'line',
    data: {
      labels: months.map(shortMonthLabel),
      datasets: [
        { label: 'VALUE', data: points.map(point => point.value), borderColor: color, backgroundColor: colorWithAlpha(color, 0.08), fill: true, tension: 0.3, pointRadius: 0, pointHitRadius: 8, borderWidth: 2 },
        { label: 'MONEY PUT IN', data: breakdown.months.map(month => month.moneyPutIn), borderColor: '#aaaaaa', borderDash: [6, 4], borderWidth: 2, pointRadius: 0, fill: false, tension: 0 },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: { display: true, labels: { color: '#aaa' } },
        tooltip: { callbacks: { label: item => item.dataset.label + ': ' + formatCurrency(item.parsed.y, mainCurrency) } },
      },
      scales: {
        x: { ticks, grid: { color: '#222' } },
        y: { ticks: { ...ticks, callback: value => formatCurrency(value, mainCurrency) }, grid: { color: '#222' } },
      },
    },
  });
}

Object.assign(Pages, {
  async _toggleFlagChip(event, accountId, field, button) {
    event.stopPropagation();
    const isOn = !button.classList.contains('on');
    button.classList.toggle('on', isOn);
    await App.toggleFlag(event, accountId, field, isOn);
  },

  // ==================== PORTFOLIOS ====================

  async portfolios() {
    const portfolios = await DB.getAll('portfolios');
    const context = await loadValuationContext();
    const mainCurrency = context.mainCurrency;
    const summaries = portfolioSummaries(context, portfolios);
    const allAccounts = [].concat(...summaries.map(summary => summary.accounts));

    const hasPortfolios = summaries.length > 0;
    document.getElementById('portfolios-empty').style.display = hasPortfolios ? 'none' : 'block';
    document.getElementById('portfolios-card').style.display = hasPortfolios ? '' : 'none';
    const strip = document.getElementById('portfolios-strip');
    strip.style.display = hasPortfolios ? '' : 'none';
    if (!hasPortfolios) return;

    const tiles = summaryTiles(context, allAccounts,
      pluralize(summaries.length, 'PORTFOLIO') + ' &middot; ' + pluralize(allAccounts.length, 'ACCOUNT'));
    strip.innerHTML = statCardsHtml([tiles.total, tiles.liquid, tiles.change]);

    // Change in value over the last 12 months, as in the stat card: the rows add up to the total
    const changeCell = accounts => {
      const yearChange = lastYearChange(context, new Set(accounts.map(figures => figures.account.id)));
      return yearChange
        ? '<td class="' + signedValueClass(yearChange.change) + '">' + signedCurrency(yearChange.change, mainCurrency) + '</td>'
        : '<td>&mdash;</td>';
    };

    // One row per portfolio, marked by a dot of its color; a click opens the portfolio and its accounts
    const portfolioRow = summary => '<tr class="ledger-row" onclick="App.navigate(\'portfolio-detail?id=' + summary.id + '\')">' +
      '<td class="ledger-name-cell"><div class="ledger-dotted"><span class="ledger-dot" style="background:' + summary.color + '"></span>' +
      '<div><div class="ledger-name">' + escapeHtml(summary.name) + '</div>' +
      '<div class="ledger-subtext">' + (summary.description ? escapeHtml(summary.description) + ' &middot; ' : '') + pluralize(summary.accounts.length, 'ACCOUNT') + '</div></div></div></td>' +
      '<td>' + formatCurrency(summary.value, mainCurrency) + '</td>' +
      '<td class="hide-below-md">' + shareBarHtml(summary.share, summary.color) + '</td>' +
      changeCell(summary.accounts) +
      '<td class="hide-below-md">' + sparklineSvg(summary.series.totals, summary.color) + '</td>' +
      '</tr>';

    const totalValue = summaries.reduce((sum, summary) => sum + summary.value, 0);
    const totalSeries = context.monthlyValues(new Set(allAccounts.map(figures => figures.account.id)));
    document.getElementById('portfolios-ledger').innerHTML =
      '<thead><tr><th>PORTFOLIO</th><th>VALUE</th><th class="hide-below-md">SHARE</th><th>CHANGE IN 12 MONTHS</th><th class="hide-below-md">TREND (12M)</th></tr></thead>' +
      '<tbody>' + summaries.map(portfolioRow).join('') + '</tbody>' +
      '<tfoot><tr><td>TOTAL</td><td>' + formatCurrency(totalValue, mainCurrency) + '</td><td class="hide-below-md">100.0%</td>' +
      changeCell(allAccounts) +
      '<td class="hide-below-md">' + sparklineSvg(totalSeries.totals, readAccent()) + '</td></tr></tfoot>';
  },

  // ==================== PORTFOLIO DETAIL ====================

  async portfolioDetail(id) {
    const portfolios = await DB.getAll('portfolios');
    const custodianNames = {};
    (await DB.getAll('custodians')).forEach(custodian => { custodianNames[custodian.id] = custodian.name; });
    const context = await loadValuationContext();
    const mainCurrency = context.mainCurrency;
    const summary = portfolioSummaries(context, portfolios).find(entry => entry.id === Number(id));

    document.getElementById('portfolio-detail-title').textContent = summary ? summary.name : 'PORTFOLIO';
    const hasAccounts = !!summary && summary.accounts.length > 0;
    document.getElementById('portfolio-detail-empty').style.display = hasAccounts ? 'none' : 'block';
    ['portfolio-detail-strip', 'portfolio-detail-charts', 'portfolio-detail-card'].forEach(elementId => {
      document.getElementById(elementId).style.display = hasAccounts ? '' : 'none';
    });
    if (!hasAccounts) return;

    const tiles = summaryTiles(context, summary.accounts,
      summary.share.toFixed(1) + '% OF ALL PORTFOLIOS<br>' + pluralize(summary.accounts.length, 'ACCOUNT'));
    // Cash only: there is no return or P&L to show. Any other account type (investment,
    // retirement, tangible asset, precious metal, real estate) adds them.
    const kind = portfolioKind(summary.accounts.map(figures => figures.account));
    document.getElementById('portfolio-detail-strip').innerHTML = statCardsHtml(kind === PORTFOLIO_KIND.cash
      ? [tiles.total, tiles.change]
      : [tiles.total, tiles.change, tiles.return, tiles.profitLoss]);

    const drawChart = () => valueOverTimeChart('portfolioDetail', document.getElementById('chart-portfolio-detail'), summary.series, summary.color, portfolioChartRange, mainCurrency);
    chartRangeButtons('portfolio-detail-ranges', drawChart);
    drawChart();

    // Side card by kind; money added counts the whole portfolio
    let sideCard;
    if (kind === PORTFOLIO_KIND.investment) {
      // Return figures of the accounts counted in performance, as the return tile counts them
      const performanceAccountIds = summary.accounts.map(figures => figures.account).filter(isPerformanceAccount).map(account => account.id);
      const performanceSeries = performanceAccountIds.length ? context.monthlyValues(new Set(performanceAccountIds)) : null;
      sideCard = riskCard(riskAndConsistency(performanceSeries, summary.series.results, context.today), mainCurrency);
    } else if (kind === PORTFOLIO_KIND.cash) {
      const expenses = await DB.getAll('expenses');
      const spending = monthlySpending(expenses, context.today,
        expense => context.rateToMain(expense.currency, expense.date || ((expense.year || '') + '-01-01')));
      const money = riskAndConsistency(null, summary.series.results, context.today).money;
      sideCard = safetyBufferCard(summary.value, spending, lowestInLastYear(summary.series.totals), money, mainCurrency);
    } else if (kind === PORTFOLIO_KIND.property) {
      const assets = summary.accounts.flatMap(figures => context.assetsByAccount[figures.account.id] || []);
      const equity = propertyEquity(assets, context.today, asset => context.rateToMain(asset.currency, context.today));
      sideCard = equityCard(equity, mainCurrency);
    } else {
      sideCard = exposureCard(portfolioExposure(summary.accounts), mainCurrency);
    }
    document.getElementById('portfolio-detail-side-title').textContent = sideCard.title;
    document.getElementById('portfolio-detail-side').innerHTML = sideCard.html;

    // One row per account, marked by a dot of its color; a click opens the account
    const accountRow = figures => {
      const account = figures.account;
      const showMainCurrency = figures.currency !== mainCurrency;
      return '<tr class="ledger-row" onclick="App.navigate(\'account-detail?id=' + Number(account.id) + '&pfid=' + summary.id + '\')">' +
        '<td class="ledger-name-cell"><div class="ledger-dotted"><span class="ledger-dot" style="background:' + figures.color + '"></span>' +
        '<div><div class="ledger-name">' + escapeHtml(account.name) + '</div>' +
        '<div class="ledger-subtext">' + accountMetaHtml(context, account, custodianNames) + '</div></div></div></td>' +
        '<td>' + formatCurrency(figures.value, figures.currency) + (showMainCurrency ? '<div class="ledger-subtext">' + formatCurrency(figures.valueInMain, mainCurrency) + '</div>' : '') + '</td>' +
        '<td class="hide-below-md">' + shareBarHtml(figures.shareOfPortfolio, figures.color) + '</td>' +
        '<td class="hide-below-xl">' + (figures.cost == null ? '&mdash;' : formatCurrency(figures.cost, figures.currency)) + '</td>' +
        '<td>' + profitLossResultHtml({ profitLoss: figures.profitLoss, percent: null }, figures.currency) + '</td>' +
        '<td class="hide-below-md' + (figures.percent == null ? '' : ' ' + signedValueClass(figures.percent)) + '">' + percentOrDash(figures.percent) + '</td>' +
        '<td class="hide-below-xl">' + profitLossResultHtml(figures.yearResult, mainCurrency) + '</td>' +
        '<td class="hide-below-xl">' + sparklineSvg(figures.series.totals, figures.color) + '</td>' +
        '<td>' + flagChipsHtml(account) + '</td></tr>';
    };
    document.getElementById('portfolio-detail-ledger').innerHTML =
      '<thead><tr><th>ACCOUNT</th><th>VALUE</th><th class="hide-below-md">SHARE</th><th class="hide-below-xl">INPUT</th><th>UNREALIZED P&amp;L</th>' +
      '<th class="hide-below-md">RETURN</th><th class="hide-below-xl">LAST 12 MONTHS</th><th class="hide-below-xl">TREND (12M)</th><th>INCLUDE IN</th></tr></thead>' +
      '<tbody>' + summary.accounts.map(accountRow).join('') + '</tbody>' +
      '<tfoot><tr><td>TOTAL</td><td>' + formatCurrency(summary.value, mainCurrency) + '</td><td class="hide-below-md">100.0%</td>' +
      '<td class="hide-below-xl">' + formatCurrency(summary.cost, mainCurrency) + '</td>' +
      '<td class="' + signedValueClass(summary.profitLoss) + '">' + signedCurrency(summary.profitLoss, mainCurrency) + '</td>' +
      '<td class="hide-below-md' + (summary.percent == null ? '' : ' ' + signedValueClass(summary.percent)) + '">' + percentOrDash(summary.percent) + '</td>' +
      '<td class="hide-below-xl">' + profitLossResultHtml(summary.yearResult, mainCurrency) + '</td>' +
      '<td class="hide-below-xl">' + sparklineSvg(summary.series.totals, summary.color) + '</td><td></td></tr></tfoot>';
  },
});
