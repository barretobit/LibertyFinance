/* ===== Portfolios and Portfolio Detail pages =====
 *
 *   #portfolios              summary strip and one table row per portfolio
 *   #portfolio-detail?id=    summary strip, value chart, year by year and one table row per account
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

// Strip tiles: a label, a headline figure and a line of context under it
function summaryStripHtml(items) {
  return items.map(item => '<div class="summary-strip-item"><span class="summary-strip-label">' + item.label + '</span>' +
    '<span class="summary-strip-value">' + item.valueHtml + '</span>' +
    (item.noteHtml ? '<span class="summary-strip-note">' + item.noteHtml + '</span>' : '') + '</div>').join('');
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

// Calendar years of a monthlyValues() result, newest first: per year the money added, the
// gain and the return, every month's return chained so money added never counts as return.
// Value-only accounts count in neither. `firstMonth` marks a first year that starts after January.
function yearByYear(monthlyResults, today) {
  const currentYear = today.substring(0, 4);
  const byYear = {};
  Object.keys(monthlyResults).sort().forEach((month, index) => {
    const year = month.substring(0, 4);
    const result = monthlyResults[month];
    if (!byYear[year]) {
      byYear[year] = { year, isCurrentYear: year === currentYear, firstMonth: index === 0 && !month.endsWith('-01') ? month : null, capitalAdded: 0, gain: 0, growth: 1 };
    }
    byYear[year].capitalAdded += result.capitalAdded;
    byYear[year].gain += result.profitLoss;
    byYear[year].growth *= 1 + result.percent / 100;
  });
  return Object.values(byYear)
    .sort((first, second) => second.year.localeCompare(first.year))
    .map(({ growth, ...year }) => ({ ...year, percent: (growth - 1) * 100 }));
}

// A signed amount without cents, "+CHF 12,257", for narrow tables
function wholeSignedCurrency(amount, currencyCode) {
  const rounded = Math.round(amount) || 0;
  const currencyInfo = CURRENCIES.find(currency => currency.code === currencyCode) || CURRENCIES[0];
  return (rounded >= 0 ? '+' : '') + currencyInfo.symbol + (currencyCode === 'JPY' ? '' : ' ') + rounded.toLocaleString(undefined, { maximumFractionDigits: 0 });
}

// The summary strip tiles of a set of accounts (all portfolios, or one), by name: each
// tile a headline and a line of context. Each page picks its tiles and their order.
// `accountFigures` come from portfolioAccountFigures().
function summaryStripTiles(context, accountFigures, totalNoteHtml) {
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

    const tiles = summaryStripTiles(context, allAccounts,
      pluralize(summaries.length, 'PORTFOLIO') + ' &middot; ' + pluralize(allAccounts.length, 'ACCOUNT'));
    strip.innerHTML = summaryStripHtml([tiles.total, tiles.liquid, tiles.change]);

    // Change in value over the last 12 months, as in the strip tile: the rows add up to the total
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

    const tiles = summaryStripTiles(context, summary.accounts,
      summary.share.toFixed(1) + '% OF ALL PORTFOLIOS<br>' + pluralize(summary.accounts.length, 'ACCOUNT'));
    // Cash only: there is no return or P&L to show. Any other account type (investment,
    // retirement, tangible asset, precious metal, real estate) adds them.
    const isCashOnly = summary.accounts.every(figures => (figures.account.accountType || ACCOUNT_TYPE.investment) === ACCOUNT_TYPE.cash);
    document.getElementById('portfolio-detail-strip').innerHTML = summaryStripHtml(isCashOnly
      ? [tiles.total, tiles.change]
      : [tiles.total, tiles.change, tiles.return, tiles.profitLoss]);

    const drawChart = () => valueOverTimeChart('portfolioDetail', document.getElementById('chart-portfolio-detail'), summary.series, summary.color, portfolioChartRange, mainCurrency);
    chartRangeButtons('portfolio-detail-ranges', drawChart);
    drawChart();

    // Year by year, newest first; a cash-only portfolio has no return to show
    const years = yearByYear(summary.series.results, context.today);
    document.getElementById('portfolio-detail-years').innerHTML = years.length === 0
      ? '<div class="empty-state">NO HISTORY YET</div>'
      : '<div class="ledger-scroll"><table class="ledger ledger-compact">' +
        '<thead><tr><th>YEAR</th><th>ADDED</th><th>GAIN</th>' + (isCashOnly ? '' : '<th>RETURN</th>') + '</tr></thead><tbody>' +
        years.map(year => '<tr><td>' + year.year + (year.isCurrentYear ? ' YTD' : '') +
          (year.firstMonth ? '<div class="ledger-subtext">FROM ' + shortMonthLabel(year.firstMonth).toUpperCase() + '</div>' : '') + '</td>' +
          '<td>' + wholeSignedCurrency(year.capitalAdded, mainCurrency) + '</td>' +
          '<td class="' + signedValueClass(year.gain) + '">' + wholeSignedCurrency(year.gain, mainCurrency) + '</td>' +
          (isCashOnly ? '' : '<td class="' + signedValueClass(year.percent) + '">' + signedPercent(year.percent, 1) + '</td>') + '</tr>').join('') +
        '</tbody></table></div>';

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
