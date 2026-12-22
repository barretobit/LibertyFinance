/* ===== Max valuation (max/js/valuation.js) =====
 *
 * Turns a profile's facts, as the LibertyFinance API stores them, into what the
 * dashboard shows: what each account is worth today, net worth, liquid net worth,
 * the split by portfolio and by account type (buildDashboard()), the cash flow and
 * investment performance of a period such as YTD (buildPeriod()), the performance of each
 * investment account over a period (buildInvestmentPerformance()), what each
 * portfolio was worth through a period, for its small chart (buildPortfolioHistory()), each
 * portfolio's accounts, the shares they hold and its split by account type and currency, for
 * the portfolios page (buildPortfolios(), holdingsOf()), the
 * incomes and planned expenses of a year (buildIncomeYear(), buildExpenseYear()), and the
 * figures of each of the last months and years, for the monthly and yearly cards
 * (buildMonthlyPerformance(), buildYearlyPerformance()), each month's surplus and saved over the
 * last 5 years (buildSurplusTrend()), liquid net worth projected over the next 12 months
 * (buildForecast()), and how far each savings goal is funded (buildGoals()). The API
 * keeps only facts (opening values, transactions, assets); every balance is computed
 * here. No page access: plain functions, tested in tests/max-valuation.test.js.
 *
 * What an account is worth today, in its own currency:
 *   - Cash, Investment, Retirement: the opening value, moved by deposits (+) and
 *     withdrawals (-), and set by each valuation, in date order. Buys and sells of
 *     shares move money inside the account, so they do not change its value.
 *   - Precious Metal: the grams held (opening grams plus buys minus sells) times
 *     today's market price; without one, the price of the latest trade.
 *   The opening value and opening grams count from the account's opening date on:
 *   before it, the account was not tracked yet.
 *   - Real Estate, Tangible Asset: the assets not sold yet, each its owned share of
 *     its value net of the mortgage still owed (see assetOwnedValue()).
 * A disabled account (DisabledOn reached) is left out everywhere.
 *
 * Amounts in other currencies are converted at today's rate (MaxMarket). A currency
 * without a rate counts 1:1 and is listed in `missingRates`, so the page can say so.
 */

const MaxValuation = (() => {
  const ASSET_ACCOUNT_TYPES = new Set(['Real Estate', 'Tangible Asset']);
  // The order account types are listed in.
  const ACCOUNT_TYPES = ['Cash Account', 'Investment Account', 'Retirement Fund', 'Precious Metal', 'Real Estate', 'Tangible Asset'];
  const DAY_MILLISECONDS = 86400000;
  const RECENT_TRANSACTION_COUNT = 10;
  // A portfolio's history has at most this many points; a short period gets one a day.
  const HISTORY_POINTS = 60;

  function isAssetAccount(account) {
    return ASSET_ACCOUNT_TYPES.has(account.type);
  }

  function isMetalAccount(account) {
    return account.type === 'Precious Metal';
  }

  function isActive(account, today) {
    return !account.disabledOn || account.disabledOn > today;
  }

  // Date order; on the same day, the order they were entered in.
  function compareTransactions(first, second) {
    return first.date.localeCompare(second.date) || first.id - second.id;
  }

  function groupBy(items, key) {
    const groups = new Map();
    items.forEach((item) => {
      if (!groups.has(item[key])) groups.set(item[key], []);
      groups.get(item[key]).push(item);
    });
    return groups;
  }

  function yearsBetween(startDate, endDate) {
    const milliseconds = Date.parse(endDate + 'T00:00:00Z') - Date.parse(startDate + 'T00:00:00Z');
    return milliseconds > 0 ? milliseconds / (365.25 * DAY_MILLISECONDS) : 0;
  }

  // ==================== Accounts ====================

  // Cash, Investment and Retirement accounts: see the top of this file.
  function recordedBalance(account, transactions, date) {
    let balance = date >= account.openingDate ? account.openingValue || 0 : 0;
    transactions
      .filter((transaction) => transaction.date <= date)
      .sort(compareTransactions)
      .forEach((transaction) => {
        const amount = Math.abs(transaction.amount || 0);
        if (transaction.type === 'valuation') balance = transaction.amount || 0;
        else if (transaction.type === 'deposit') balance += amount;
        else if (transaction.type === 'withdrawal') balance -= amount;
      });
    return balance;
  }

  function metalGrams(account, transactions, date) {
    let grams = date >= account.openingDate ? account.openingQuantity || 0 : 0;
    transactions
      .filter((transaction) => transaction.date <= date && (transaction.type === 'buy' || transaction.type === 'sell'))
      .forEach((transaction) => {
        const quantity = Math.abs(transaction.quantity || 0);
        grams += transaction.type === 'buy' ? quantity : -quantity;
      });
    return Math.max(0, grams);
  }

  // Price per gram of the latest trade on or before `date`, else the opening value per opening
  // gram; null without either.
  function lastKnownPricePerGram(account, transactions, date) {
    const trades = transactions
      .filter((transaction) => (transaction.type === 'buy' || transaction.type === 'sell') && transaction.unitPrice > 0 && transaction.date <= date)
      .sort(compareTransactions);
    if (trades.length) return trades[trades.length - 1].unitPrice;
    return account.openingQuantity > 0 ? (account.openingValue || 0) / account.openingQuantity : null;
  }

  // The latest history entry of a kind ('value' or 'mortgage') on or before `date`, or null.
  function latestHistory(history, kind, date) {
    return history
      .filter((entry) => entry.kind === kind && entry.date <= date)
      .reduce((latest, entry) => (!latest || entry.date > latest.date || (entry.date === latest.date && entry.id > latest.id) ? entry : latest), null);
  }

  // Owned value of an asset on `date`, in the asset's currency: the owned share of its full
  // value minus the mortgage still owed. Zero before the purchase and from the sale on.
  // The full value starts from the latest dated value (else the purchase value, on the
  // purchase date) and moves by DepreciationPercent a year, straight line, never below zero
  // (a negative percent is a rise in value). The mortgage is the latest dated one, else the
  // mortgage at purchase.
  function assetOwnedValue(asset, history, date) {
    if (asset.purchaseDate > date || (asset.saleDate && asset.saleDate <= date)) return 0;
    const valuation = latestHistory(history, 'value', date);
    const startValue = valuation ? valuation.amount : asset.purchaseValue || 0;
    const startDate = valuation ? valuation.date : asset.purchaseDate;
    const fullValue = startValue * Math.max(0, 1 - ((asset.depreciationPercent || 0) / 100) * yearsBetween(startDate, date));
    const mortgageEntry = latestHistory(history, 'mortgage', date);
    const mortgage = mortgageEntry ? mortgageEntry.amount : asset.mortgageAtPurchase || 0;
    return (fullValue - mortgage) * ((asset.ownershipPercent == null ? 100 : asset.ownershipPercent) / 100);
  }

  // ==================== Valuing with one set of rates ====================

  // Values the profile's accounts with one set of rates (MaxMarket.createRates(), or null
  // while they load). An amount without a rate counts 1:1; once there are rates, a currency
  // that has none is remembered (missingRates), and so is a metal without a price.
  function createValuer(data, rates) {
    const missingRates = new Set();
    let missingMetalPrice = false;
    const transactionsByAccount = groupBy(data.transactions || [], 'accountId');
    const assetsByAccount = groupBy(data.assets || [], 'accountId');
    const historyByAsset = groupBy(data.assetHistory || [], 'assetId');

    function convert(amount, fromCurrency, toCurrency) {
      if (fromCurrency === toCurrency) return amount;
      const factor = rates ? rates.rate(fromCurrency, toCurrency) : null;
      if (factor != null) return amount * factor;
      if (rates) [fromCurrency, toCurrency].filter((currency) => !rates.knows(currency)).forEach((currency) => missingRates.add(currency));
      return amount;
    }

    // What the account is worth on `date`, in its own currency (see the top of this file).
    // Metals are priced with the rates' metal price.
    function accountValue(account, date) {
      const transactions = transactionsByAccount.get(account.id) || [];
      if (isAssetAccount(account)) {
        return (assetsByAccount.get(account.id) || []).reduce(
          (sum, asset) => sum + convert(assetOwnedValue(asset, historyByAsset.get(asset.id) || [], date), asset.currency, account.currency),
          0,
        );
      }
      if (isMetalAccount(account)) {
        const grams = metalGrams(account, transactions, date);
        const marketPrice = rates ? rates.metalPerGram(account.metalType, account.currency) : null;
        if (marketPrice != null) return grams * marketPrice;
        if (grams > 0) missingMetalPrice = true;
        const knownPrice = lastKnownPricePerGram(account, transactions, date);
        return knownPrice != null ? grams * knownPrice : recordedBalance(account, transactions, date);
      }
      return recordedBalance(account, transactions, date);
    }

    return {
      convert,
      accountValue,
      transactionsOf: (accountId) => transactionsByAccount.get(accountId) || [],
      missingRates: () => [...missingRates].sort(),
      missingMetalPrice: () => Boolean(rates) && missingMetalPrice,
    };
  }

  // Money a transaction moves into (+) or out of (-) its account, in the account's currency:
  // deposits and metal buys in, withdrawals and metal sells out. A share trade moves money
  // inside the account and a valuation states a value: neither moves any.
  function moneyMoved(account, transaction) {
    const amount = Math.abs(transaction.amount || 0);
    if (transaction.type === 'deposit') return amount;
    if (transaction.type === 'withdrawal') return -amount;
    if (isMetalAccount(account) && transaction.type === 'buy') return amount;
    if (isMetalAccount(account) && transaction.type === 'sell') return -amount;
    return 0;
  }

  // Accounts whose result is investment performance: TrackPerformance on, not value-only
  // (others pay into it) and not valued from assets (a home or a car is no investment).
  function isPerformanceAccount(account) {
    return account.trackPerformance !== false && !account.valueOnly && !isAssetAccount(account);
  }

  // ==================== Dashboard ====================

  // data: { profile, portfolios, accounts, transactions, assets, assetHistory, incomes, expenses }
  // as the API sends them; rates: MaxMarket.createRates() or null while they load;
  // today: 'YYYY-MM-DD' (the user's day).
  function buildDashboard(data, rates, today) {
    const mainCurrency = data.profile.mainCurrency;
    const valuer = createValuer(data, rates);

    // ----- Accounts, portfolios, types -----

    const activeAccounts = (data.accounts || []).filter((account) => isActive(account, today));
    const accounts = activeAccounts.map((account) => {
      const value = valuer.accountValue(account, today);
      return {
        id: account.id,
        portfolioId: account.portfolioId,
        name: account.name,
        type: account.type,
        currency: account.currency,
        value,
        valueInMain: valuer.convert(value, account.currency, mainCurrency),
        inNetWorth: account.includeInNetWorth !== false,
        inLiquidNetWorth: account.includeInNetWorth !== false && account.includeInLiquidNetWorth !== false,
      };
    });

    const counted = accounts.filter((account) => account.inNetWorth);
    const netWorth = counted.reduce((sum, account) => sum + account.valueInMain, 0);
    const liquidNetWorth = accounts.filter((account) => account.inLiquidNetWorth).reduce((sum, account) => sum + account.valueInMain, 0);
    const shareOf = (value) => (netWorth > 0 ? Math.max(0, (value / netWorth) * 100) : 0);
    const byValue = (first, second) => second.value - first.value;

    const accountsByPortfolio = groupBy(accounts, 'portfolioId');
    const portfolios = (data.portfolios || [])
      .map((portfolio) => {
        const portfolioAccounts = (accountsByPortfolio.get(portfolio.id) || []).sort((first, second) => second.valueInMain - first.valueInMain);
        const value = portfolioAccounts.filter((account) => account.inNetWorth).reduce((sum, account) => sum + account.valueInMain, 0);
        return { id: portfolio.id, name: portfolio.name, value, share: shareOf(value), accounts: portfolioAccounts };
      })
      .filter((portfolio) => portfolio.accounts.length > 0)
      .sort(byValue);

    const accountTypes = ACCOUNT_TYPES.map((type) => {
      const value = counted.filter((account) => account.type === type).reduce((sum, account) => sum + account.valueInMain, 0);
      const count = counted.filter((account) => account.type === type).length;
      return { type, value, share: shareOf(value), count };
    })
      .filter((group) => group.count > 0)
      .sort(byValue);

    // ----- Latest transactions -----

    const accountsById = new Map((data.accounts || []).map((account) => [account.id, account]));
    const recentTransactions = [...(data.transactions || [])]
      .filter((transaction) => accountsById.has(transaction.accountId))
      .sort((first, second) => compareTransactions(second, first))
      .slice(0, RECENT_TRANSACTION_COUNT)
      .map((transaction) => {
        const account = accountsById.get(transaction.accountId);
        return { id: transaction.id, date: transaction.date, type: transaction.type, amount: transaction.amount, symbol: transaction.symbol || null, accountName: account.name, currency: account.currency };
      });

    // Rates only matter when something is in another currency or is metal.
    const needsRates =
      accounts.some((account) => account.currency !== mainCurrency || account.type === 'Precious Metal') ||
      (data.assets || []).some((asset) => asset.currency !== (accountsById.get(asset.accountId) || {}).currency) ||
      (data.incomes || []).some((item) => item.currency !== mainCurrency) ||
      (data.expenses || []).some((item) => item.currency !== mainCurrency);

    return {
      mainCurrency,
      netWorth,
      liquidNetWorth,
      accountCount: accounts.length,
      portfolios,
      accountTypes,
      recentTransactions,
      needsRates,
      missingRates: valuer.missingRates(),
      missingMetalPrice: valuer.missingMetalPrice(),
    };
  }

  // ==================== Period ====================

  // The periods the dashboard offers, in the order of its selector.
  const PERIODS = ['ytd', '3m', '6m', '1y'];
  // The longer periods of the portfolios page's chart, after PERIODS.
  const LONG_PERIODS = ['3y', '5y', 'max'];
  const PERIOD_MONTHS = { '3m': 3, '6m': 6, '1y': 12, '3y': 36, '5y': 60 };

  // The first day the profile's accounts hold anything: the earliest opening date or
  // transaction; null without either.
  function firstAccountDay(data) {
    const days = [...(data.accounts || []).map((account) => account.openingDate), ...(data.transactions || []).map((transaction) => transaction.date)].filter(Boolean);
    return days.length ? days.reduce((first, day) => (day < first ? day : first)) : null;
  }

  // First day of a period that ends today: YTD starts on 1 January; 3M, 6M, 1Y, 3Y and 5Y are
  // that many calendar months, this one included (3M on 18 December: 1 October to 18
  // December); MAX starts on the first day of the accounts (firstAccountDay(); `data` is
  // needed for it only), or on 1 January without any, and never after today.
  function periodStart(period, today, data) {
    const year = Number(today.substring(0, 4));
    if (period === 'ytd') return year + '-01-01';
    if (period === 'max') {
      const first = (data && firstAccountDay(data)) || year + '-01-01';
      return first < today ? first : today;
    }
    const monthIndex = Number(today.substring(5, 7)) - 1;
    return new Date(Date.UTC(year, monthIndex - (PERIOD_MONTHS[period] - 1), 1)).toISOString().substring(0, 10);
  }

  // 'YYYY-MM' of every month from `startDate` to `endDate`, both included.
  function monthsBetween(startDate, endDate) {
    const months = [];
    for (let month = startDate.substring(0, 7); month <= endDate.substring(0, 7); ) {
      months.push(month);
      const [year, monthNumber] = month.split('-').map(Number);
      month = new Date(Date.UTC(year, monthNumber, 1)).toISOString().substring(0, 7);
    }
    return months;
  }

  function dayBefore(date) {
    return new Date(Date.parse(date + 'T00:00:00Z') - DAY_MILLISECONDS).toISOString().substring(0, 10);
  }

  // The day before a period starts: the investments' start value is what they were worth then.
  function periodStartDay(period, today, data) {
    return dayBefore(periodStart(period, today, data));
  }

  // Expenses planned for a month ('YYYY-MM'), converted by toMain(amount, currency): monthly
  // ones in full, yearly ones in their payment month, or a twelfth every month when they have none,
  // one-off ('once') ones in their payment month (they always have one).
  function plannedExpenses(expenses, month, toMain) {
    const year = Number(month.substring(0, 4));
    const monthNumber = Number(month.substring(5, 7));
    return expenses
      .filter((item) => item.year === year)
      .reduce((sum, item) => {
        const amount = toMain(item.amount, item.currency);
        if (item.frequency === 'monthly') return sum + amount;
        if (item.paymentMonth) return item.paymentMonth === monthNumber ? sum + amount : sum;
        return sum + amount / 12;
      }, 0);
  }

  // Cash flow and investment result of a period that ends today, in the main currency.
  // period: one of PERIODS (see periodStart()); rates: today's; startRates: those of the day
  // before the period (MaxMarket.loadOn()), for what the investments were worth then; null:
  // today's rates stand in, and startRatesMissing says so when it matters.
  //   - Income: recorded for the period's months. Expenses: planned for them.
  //   - Saved: money that reached the accounts from the first day to today (see moneyMoved()).
  //     Value-only accounts are left out: that money is not the user's.
  //   - Savings rate: what is left of income after expenses, (income - expenses) ÷ income × 100,
  //     as Luc's surplus rate; null without income.
  //   - Investment performance of the performance accounts (see isPerformanceAccount()): gain is
  //     their value today minus their value the day before the period minus the money added
  //     since; percent is the gain on that start value plus the money added. An account opened
  //     during the period brings its opening value in as start value: neither added nor gained.
  function buildPeriod(data, period, rates, startRates, today) {
    const mainCurrency = data.profile.mainCurrency;
    const startDate = periodStart(period, today, data);
    const startDay = periodStartDay(period, today, data);
    const months = monthsBetween(startDate, today);
    const valuer = createValuer(data, rates);
    const startValuer = createValuer(data, startRates || rates);
    const toMain = (amount, currency) => valuer.convert(amount, currency, mainCurrency);
    const inPeriod = (transaction) => transaction.date >= startDate && transaction.date <= today;

    const income = (data.incomes || [])
      .filter((item) => months.includes(item.month))
      .reduce((sum, item) => sum + toMain(item.amount, item.currency), 0);
    const expenses = months.reduce((sum, month) => sum + plannedExpenses(data.expenses || [], month, toMain), 0);

    const accountsById = new Map((data.accounts || []).map((account) => [account.id, account]));
    const saved = (data.transactions || []).filter(inPeriod).reduce((sum, transaction) => {
      const account = accountsById.get(transaction.accountId);
      if (!account || account.valueOnly) return sum;
      return sum + toMain(moneyMoved(account, transaction), account.currency);
    }, 0);

    const performanceAccounts = (data.accounts || []).filter((account) => isActive(account, today) && isPerformanceAccount(account));
    let startValue = 0;
    let moneyAdded = 0;
    let endValue = 0;
    performanceAccounts.forEach((account) => {
      startValue += startValuer.convert(startValuer.accountValue(account, startDay), account.currency, mainCurrency);
      if (account.openingDate >= startDate && account.openingDate <= today) startValue += toMain(account.openingValue || 0, account.currency);
      moneyAdded += valuer
        .transactionsOf(account.id)
        .filter(inPeriod)
        .reduce((sum, transaction) => sum + toMain(moneyMoved(account, transaction), account.currency), 0);
      endValue += toMain(valuer.accountValue(account, today), account.currency);
    });
    const gain = endValue - startValue - moneyAdded;
    const base = startValue + moneyAdded;
    const needsStartRates = performanceAccounts.some((account) => account.currency !== mainCurrency || isMetalAccount(account));

    return {
      period,
      startDate,
      startDay,
      endDate: today,
      income,
      expenses,
      saved,
      savingsRate: income > 0 ? ((income - expenses) / income) * 100 : null,
      performance: {
        accountCount: performanceAccounts.length,
        startValue,
        moneyAdded,
        endValue,
        gain,
        percent: base > 0 ? (gain / base) * 100 : null,
      },
      needsStartRates,
      startRatesMissing: needsStartRates && !startRates,
    };
  }

  // ==================== Investment performance per account ====================

  // The result of each performance account (see isPerformanceAccount()) over a period that ends
  // today, in the account's own currency, counted as buildPeriod() counts them all together:
  //   - gain: the value today minus the value the day before the period minus the money added
  //     since (see moneyMoved()); an account opened during the period brings its opening value
  //     in as start value: neither added nor gained
  //   - percent: the gain on the start value plus the money added; null when that is zero or less
  // Only metal accounts need rates for this: their start value uses the metal price of startRates
  // (the day before the period, MaxMarket.loadOn()); null: today's stands in, and
  // startRatesMissing says so. Highest gain first, compared in the main currency at today's
  // rates (gainInMain), so accounts in other currencies sort among the others.
  function buildInvestmentPerformance(data, period, rates, startRates, today) {
    const mainCurrency = data.profile.mainCurrency;
    const startDate = periodStart(period, today, data);
    const startDay = periodStartDay(period, today, data);
    const valuer = createValuer(data, rates);
    const startValuer = createValuer(data, startRates || rates);
    const inPeriod = (transaction) => transaction.date >= startDate && transaction.date <= today;
    const performanceAccounts = (data.accounts || []).filter((account) => isActive(account, today) && isPerformanceAccount(account));

    const accounts = performanceAccounts
      .map((account) => {
        let startValue = startValuer.accountValue(account, startDay);
        if (account.openingDate >= startDate && account.openingDate <= today) startValue += account.openingValue || 0;
        const moneyAdded = valuer
          .transactionsOf(account.id)
          .filter(inPeriod)
          .reduce((sum, transaction) => sum + moneyMoved(account, transaction), 0);
        const endValue = valuer.accountValue(account, today);
        const gain = endValue - startValue - moneyAdded;
        const base = startValue + moneyAdded;
        return {
          id: account.id,
          name: account.name,
          type: account.type,
          currency: account.currency,
          startValue,
          moneyAdded,
          endValue,
          gain,
          percent: base > 0 ? (gain / base) * 100 : null,
          gainInMain: valuer.convert(gain, account.currency, mainCurrency),
          // What the percent is counted on, in the main currency: lets a page add up the
          // return of several accounts (the portfolios page, one portfolio at a time).
          baseInMain: valuer.convert(base, account.currency, mainCurrency),
        };
      })
      .sort((first, second) => second.gainInMain - first.gainInMain);
    const needsStartRates = performanceAccounts.some(isMetalAccount);

    return { period, startDate, startDay, endDate: today, accounts, needsStartRates, startRatesMissing: needsStartRates && !startRates };
  }

  // ==================== Portfolio history ====================

  function addDays(date, days) {
    return new Date(Date.parse(date + 'T00:00:00Z') + days * DAY_MILLISECONDS).toISOString().substring(0, 10);
  }

  // The days a history is valued on: `startDay`, then evenly spaced (one a day when there are
  // HISTORY_POINTS or fewer), and `today` last.
  function historyDays(startDay, today) {
    const span = Math.round((Date.parse(today + 'T00:00:00Z') - Date.parse(startDay + 'T00:00:00Z')) / DAY_MILLISECONDS);
    const step = Math.max(1, Math.ceil(span / (HISTORY_POINTS - 1)));
    const days = [];
    for (let offset = 0; offset < span; offset += step) days.push(addDays(startDay, offset));
    days.push(today);
    return days;
  }

  // What each portfolio was worth from the day before a period (see periodStartDay()) to
  // today, in the main currency: a Map of portfolio id to
  //   { points: [{ date, value }], startValue, endValue, change, percent }
  // change is endValue minus startValue; percent is that change on startValue, null when
  // startValue is zero or less. The portfolios are those of buildDashboard(): with an account
  // still active today. Their value is buildDashboard()'s on every day: the accounts in net
  // worth, each from its opening date until it is disabled.
  // Every day is valued with today's rates and metal prices (rates), so the line shows what
  // changed in the accounts (money in and out, recorded values, grams bought and sold, assets),
  // not exchange rates or metal prices.
  function buildPortfolioHistory(data, period, rates, today) {
    const mainCurrency = data.profile.mainCurrency;
    const valuer = createValuer(data, rates);
    const days = historyDays(periodStartDay(period, today, data), today);
    const accountsByPortfolio = groupBy(data.accounts || [], 'portfolioId');
    const histories = new Map();

    (data.portfolios || []).forEach((portfolio) => {
      const accounts = accountsByPortfolio.get(portfolio.id) || [];
      if (!accounts.some((account) => isActive(account, today))) return;
      const counted = accounts.filter((account) => account.includeInNetWorth !== false);
      const points = days.map((date) => ({
        date,
        value: counted
          .filter((account) => isActive(account, date))
          .reduce((sum, account) => sum + valuer.convert(valuer.accountValue(account, date), account.currency, mainCurrency), 0),
      }));
      const startValue = points[0].value;
      const endValue = points[points.length - 1].value;
      const change = endValue - startValue;
      histories.set(portfolio.id, { points, startValue, endValue, change, percent: startValue > 0 ? (change / startValue) * 100 : null });
    });
    return histories;
  }

  // ==================== Portfolios page ====================

  // Shares and ETFs an account holds on `date`, from its buys and sells with a symbol: each
  // symbol's shares (buys minus sells) and its cost, at the average price paid. A buy adds what
  // it cost (fee included); a sell takes out the cost of the shares sold at that average, so
  // the cost left is what the shares still held cost. Symbols sold out are left out; the
  // costliest first.
  function holdingsOf(transactions, date) {
    const bySymbol = new Map();
    transactions
      .filter((transaction) => transaction.symbol && (transaction.type === 'buy' || transaction.type === 'sell') && transaction.date <= date)
      .sort(compareTransactions)
      .forEach((transaction) => {
        const holding = bySymbol.get(transaction.symbol) || { symbol: transaction.symbol, shares: 0, cost: 0 };
        const quantity = Math.abs(transaction.quantity || 0);
        if (transaction.type === 'buy') {
          holding.shares += quantity;
          holding.cost += Math.abs(transaction.amount || 0);
        } else if (holding.shares > 0) {
          const soldShare = Math.min(1, quantity / holding.shares);
          holding.cost -= holding.cost * soldShare;
          holding.shares = Math.max(0, holding.shares - quantity);
        }
        bySymbol.set(transaction.symbol, holding);
      });
    return [...bySymbol.values()]
      .filter((holding) => holding.shares > 1e-9)
      .map((holding) => ({ ...holding, averagePrice: holding.cost / holding.shares }))
      .sort((first, second) => second.cost - first.cost || first.symbol.localeCompare(second.symbol));
  }

  // Splits accounts ({ valueInMain }) into groups by key(account): each group's value and its
  // share of `total`, the largest first. Accounts left out of net worth are not counted.
  function splitBy(accounts, key, total) {
    const values = new Map();
    accounts
      .filter((account) => account.inNetWorth)
      .forEach((account) => values.set(key(account), (values.get(key(account)) || 0) + account.valueInMain));
    return [...values.entries()]
      .map(([name, value]) => ({ name, value, share: total > 0 ? Math.max(0, (value / total) * 100) : 0 }))
      .sort((first, second) => second.value - first.value);
  }

  // The portfolios page: every portfolio, the largest first (as on the dashboard; those without
  // an open account last, by name, so a new one can get its first account), with its share of
  // all portfolios, its accounts (the largest first, each with
  // its custodian, its share of the portfolio, the shares it holds and, for metal, its grams)
  // and its split by account type and by currency. `total` is what the portfolios are worth
  // together, which is net worth.
  function buildPortfolios(data, rates, today) {
    const dashboard = buildDashboard(data, rates, today);
    const accountsById = new Map((data.accounts || []).map((account) => [account.id, account]));
    const custodianNames = new Map((data.custodians || []).map((custodian) => [custodian.id, custodian.name]));
    const transactionsByAccount = groupBy(data.transactions || [], 'accountId');
    const total = dashboard.netWorth;

    const withAccounts = new Set(dashboard.portfolios.map((portfolio) => portfolio.id));
    const withoutAccounts = (data.portfolios || [])
      .filter((portfolio) => !withAccounts.has(portfolio.id))
      .map((portfolio) => ({ id: portfolio.id, name: portfolio.name, value: 0, accounts: [] }))
      .sort((first, second) => first.name.localeCompare(second.name));

    const portfolios = [...dashboard.portfolios, ...withoutAccounts].map((portfolio) => {
      const accounts = portfolio.accounts.map((summary) => {
        const account = accountsById.get(summary.id);
        const transactions = transactionsByAccount.get(account.id) || [];
        return {
          ...summary,
          custodianName: custodianNames.get(account.custodianId) || null,
          metalType: account.metalType || null,
          grams: isMetalAccount(account) ? metalGrams(account, transactions, today) : null,
          holdings: isMetalAccount(account) || isAssetAccount(account) ? [] : holdingsOf(transactions, today),
          valueOnly: Boolean(account.valueOnly),
          tracksPerformance: isPerformanceAccount(account),
          shareOfPortfolio: summary.inNetWorth && portfolio.value > 0 ? Math.max(0, (summary.valueInMain / portfolio.value) * 100) : null,
        };
      });
      const description = (data.portfolios || []).find((item) => item.id === portfolio.id).description || '';
      return {
        id: portfolio.id,
        name: portfolio.name,
        description,
        value: portfolio.value,
        share: total > 0 ? Math.max(0, (portfolio.value / total) * 100) : 0,
        accounts,
        byType: splitBy(accounts, (account) => account.type, portfolio.value),
        byCurrency: splitBy(accounts, (account) => account.currency, portfolio.value),
      };
    });

    return {
      mainCurrency: dashboard.mainCurrency,
      total,
      accountCount: dashboard.accountCount,
      portfolios,
      needsRates: dashboard.needsRates,
      missingRates: dashboard.missingRates,
      missingMetalPrice: dashboard.missingMetalPrice,
    };
  }

  // ==================== Incomes and expenses of a year ====================

  // An income counts in its month ('YYYY-MM'); its date, when it has one, falls in that month.
  // A planned expense belongs to a year: a monthly one costs its amount every month of it, a
  // yearly one its amount once (in its payment month, or spread when it has none), a one-off
  // ('once') one its amount in its payment month.
  // Amounts in another currency are converted to the main currency at today's rates.

  const MONTHS_IN_YEAR = 12;

  // What a planned expense costs over its year, in its own currency.
  function yearlyCost(expense) {
    return expense.frequency === 'monthly' ? expense.amount * MONTHS_IN_YEAR : expense.amount;
  }

  // Change of `total` against `previousTotal`: { amount, percent }; percent is on the size of
  // the previous total (a negative net worth that shrinks is a rise), null when it is 0.
  function changeAgainst(total, previousTotal) {
    const amount = total - previousTotal;
    return { amount, percent: previousTotal !== 0 ? (amount / Math.abs(previousTotal)) * 100 : null };
  }

  // The incomes of a calendar year (a number), in the main currency.
  //   - total; perMonth: the total spread over the months that have an income (0 without any)
  //   - months: those with an income, the latest first, each { month, total, incomes } with
  //     its incomes the latest first (by date; one without a date after those of its month
  //     that have one; then the last entered first)
  //   - change: against the year before, or null when either year has no income. For the
  //     year in progress only its months up to today's count, in both years, so the two compare.
  //   - previousYearMonths: how many months of each year the change compares (12, or fewer
  //     for the year in progress)
  function buildIncomeYear(data, year, rates, today) {
    const mainCurrency = data.profile.mainCurrency;
    const valuer = createValuer(data, rates);
    const toMain = (income) => valuer.convert(income.amount, income.currency, mainCurrency);
    const incomes = data.incomes || [];
    const yearText = String(year);
    const ofYear = (text) => incomes.filter((income) => income.month.substring(0, 4) === text);
    const yearIncomes = ofYear(yearText);

    const byMonth = groupBy(yearIncomes, 'month');
    const months = [...byMonth.keys()]
      .sort()
      .reverse()
      .map((month) => {
        const monthIncomes = byMonth
          .get(month)
          .slice()
          .sort((first, second) => (second.date || '').localeCompare(first.date || '') || second.id - first.id);
        return { month, total: monthIncomes.reduce((sum, income) => sum + toMain(income), 0), incomes: monthIncomes };
      });
    const total = months.reduce((sum, month) => sum + month.total, 0);

    const comparedMonths = yearText === today.substring(0, 4) ? Number(today.substring(5, 7)) : MONTHS_IN_YEAR;
    const inComparedMonths = (income) => Number(income.month.substring(5, 7)) <= comparedMonths;
    const previousIncomes = ofYear(String(year - 1));
    const sumInMain = (list) => list.filter(inComparedMonths).reduce((sum, income) => sum + toMain(income), 0);
    const change = yearIncomes.length && previousIncomes.length ? changeAgainst(sumInMain(yearIncomes), sumInMain(previousIncomes)) : null;

    return {
      year,
      mainCurrency,
      total,
      perMonth: months.length ? total / months.length : 0,
      months,
      change,
      comparedMonths,
      needsRates: incomes.some((income) => income.currency !== mainCurrency),
      missingRates: valuer.missingRates(),
    };
  }

  // The expenses planned for a year (a number), in the main currency.
  //   - total: what they cost over the year; perMonth: the total ÷ 12
  //   - expenses: each with yearlyCost, what it costs over the year in the main currency;
  //     the costliest first (then by description)
  //   - change: against the plan of the year before, or null when either year has none
  function buildExpenseYear(data, year, rates) {
    const mainCurrency = data.profile.mainCurrency;
    const valuer = createValuer(data, rates);
    const costInMain = (expense) => valuer.convert(yearlyCost(expense), expense.currency, mainCurrency);
    const allExpenses = data.expenses || [];
    const expenses = allExpenses
      .filter((expense) => expense.year === year)
      .map((expense) => ({ ...expense, yearlyCost: costInMain(expense) }))
      .sort((first, second) => second.yearlyCost - first.yearlyCost || first.description.localeCompare(second.description));
    const total = expenses.reduce((sum, expense) => sum + expense.yearlyCost, 0);
    const previous = allExpenses.filter((expense) => expense.year === year - 1);
    const change = expenses.length && previous.length ? changeAgainst(total, previous.reduce((sum, expense) => sum + costInMain(expense), 0)) : null;

    return {
      year,
      mainCurrency,
      total,
      perMonth: total / MONTHS_IN_YEAR,
      expenses,
      change,
      needsRates: allExpenses.some((expense) => expense.currency !== mainCurrency),
      missingRates: valuer.missingRates(),
    };
  }

  // ==================== Monthly and yearly performance ====================

  // The monthly card shows 12 months at most, the yearly card 5 years, the ones in progress
  // included; neither goes back before the first cash flow month (see firstCashFlowMonth()).
  const PERFORMANCE_MONTHS = 12;
  const PERFORMANCE_YEARS = 5;

  // 'YYYY-MM' `count` months after `month` (before it when negative).
  function addMonths(month, count) {
    const [year, monthNumber] = month.split('-').map(Number);
    return new Date(Date.UTC(year, monthNumber - 1 + count, 1)).toISOString().substring(0, 7);
  }

  function lastDayOfMonth(month) {
    const [year, monthNumber] = month.split('-').map(Number);
    return new Date(Date.UTC(year, monthNumber, 0)).toISOString().substring(0, 10);
  }

  function dayNumber(date) {
    return Date.parse(date + 'T00:00:00Z') / DAY_MILLISECONDS;
  }

  // The first day the profile has anything on: an account's opening date, a transaction, the
  // first day of an income's month or of a planned expense's year. null when it has nothing.
  function firstDataDay(data) {
    const days = [
      ...(data.accounts || []).map((account) => account.openingDate),
      ...(data.transactions || []).map((transaction) => transaction.date),
      ...(data.incomes || []).map((income) => income.month && income.month + '-01'),
      ...(data.expenses || []).map((expense) => expense.year && expense.year + '-01-01'),
    ].filter(Boolean);
    return days.length ? days.reduce((first, day) => (day < first ? day : first)) : null;
  }

  // The first month ('YYYY-MM') with both incomes and expenses registered: that of the first
  // income or of the first planned expense, whichever is later. An expense starts in its payment
  // month, or in January of its year when it has none. null without incomes or without expenses.
  function firstCashFlowMonth(data) {
    const earliest = (months) => (months.length ? months.reduce((first, month) => (month < first ? month : first)) : null);
    const firstIncome = earliest((data.incomes || []).map((income) => income.month).filter(Boolean));
    const firstExpense = earliest(
      (data.expenses || [])
        .filter((expense) => expense.year)
        .map((expense) => expense.year + '-' + String((expense.frequency !== 'monthly' && expense.paymentMonth) || 1).padStart(2, '0')),
    );
    if (!firstIncome || !firstExpense) return null;
    return firstIncome > firstExpense ? firstIncome : firstExpense;
  }

  // Time-weighted return, in percent: how investments worth `startValue` at the start grew to
  // `endValue`, with the timing and size of the money moved in (+) or out (-) taken out.
  // flows: [{ day, amount }] in date order; valueBefore(day): what the investments were worth
  // the evening before that day. The period is cut before each flow; the growth of each part
  // (its end value ÷ its start value) is chained. A part that starts with nothing invested is
  // left out; null when every part is.
  function timeWeightedReturn(startValue, flows, endValue, valueBefore) {
    let growth = 1;
    let counted = false;
    let partStart = startValue;
    flows.forEach(({ day, amount }) => {
      const partEnd = valueBefore(day);
      if (partStart > 0) {
        growth *= partEnd / partStart;
        counted = true;
      }
      partStart = partEnd + amount;
    });
    if (partStart > 0) {
      growth *= endValue / partStart;
      counted = true;
    }
    return counted ? (growth - 1) * 100 : null;
  }

  // Money-weighted return (internal rate of return), in percent over the whole period from the
  // evening of `startDay` to `endDate`: the rate at which the start value and each flow, grown
  // for the time it was invested, add up to the end value. A flow counts from the evening
  // before its day, as in timeWeightedReturn(). null when no money was at work, or when no rate
  // from -99.9% to +1000% fits.
  function moneyWeightedReturn(startDay, startValue, flows, endDate, endValue) {
    const invested = startValue + flows.reduce((sum, flow) => sum + Math.max(0, flow.amount), 0);
    if (invested <= 0) return null;
    const span = dayNumber(endDate) - dayNumber(startDay);
    const cashFlows = [
      { share: 0, amount: -startValue },
      ...flows.map((flow) => ({ share: (dayNumber(flow.day) - 1 - dayNumber(startDay)) / span, amount: -flow.amount })),
      { share: 1, amount: endValue },
    ];
    const netValue = (rate) => cashFlows.reduce((sum, cashFlow) => sum + cashFlow.amount / Math.pow(1 + rate, cashFlow.share), 0);
    let low = -0.999;
    let high = 10;
    if (netValue(low) * netValue(high) > 0) return null;
    for (let step = 0; step < 100; step++) {
      const middle = (low + high) / 2;
      if (netValue(middle) * netValue(low) > 0) low = middle;
      else high = middle;
    }
    return ((low + high) / 2) * 100;
  }

  // What the monthly and yearly cards share. A day is valued with its own rates once they are
  // loaded (ratesByDay: a Map of 'YYYY-MM-DD' to MaxMarket.loadOn()'s rates, null when they
  // could not be loaded); today's stand in until then, and for today itself. Incomes, expenses
  // and money saved are converted at today's rates, as buildPeriod() does.
  function createPerformanceContext(data, rates, ratesByDay, today) {
    const mainCurrency = data.profile.mainCurrency;
    const accounts = data.accounts || [];
    const accountsById = new Map(accounts.map((account) => [account.id, account]));
    const valuersByRates = new Map();
    const ratesOn = (day) => (day === today ? rates : (ratesByDay && ratesByDay.get(day)) || rates);
    function valuerOn(day) {
      const dayRates = ratesOn(day);
      if (!valuersByRates.has(dayRates)) valuersByRates.set(dayRates, createValuer(data, dayRates));
      return valuersByRates.get(dayRates);
    }
    const toMain = (amount, currency) => valuerOn(today).convert(amount, currency, mainCurrency);
    const assetsByAccount = groupBy(data.assets || [], 'accountId');
    const historyByAsset = groupBy(data.assetHistory || [], 'assetId');
    // Past days need rates of their own only when something is in another currency or is metal.
    const needsDayRates =
      accounts.some((account) => account.currency !== mainCurrency || isMetalAccount(account)) || (data.assets || []).some((asset) => asset.currency !== mainCurrency);
    const firstDay = firstDataDay(data);
    const firstWealthDay = firstAccountDay(data);

    const incomeOf = (months) =>
      (data.incomes || []).filter((income) => months.includes(income.month)).reduce((sum, income) => sum + toMain(income.amount, income.currency), 0);
    const expensesOf = (months) => months.reduce((sum, month) => sum + plannedExpenses(data.expenses || [], month, toMain), 0);

    // Net worth and liquid net worth on `date`, as buildDashboard() counts them today.
    function wealthOn(date) {
      const valuer = valuerOn(date);
      let netWorth = 0;
      let liquidNetWorth = 0;
      accounts
        .filter((account) => isActive(account, date) && account.includeInNetWorth !== false)
        .forEach((account) => {
          const value = valuer.convert(valuer.accountValue(account, date), account.currency, mainCurrency);
          netWorth += value;
          if (account.includeInLiquidNetWorth !== false) liquidNetWorth += value;
        });
      return { netWorth, liquidNetWorth };
    }

    // How `accountList` did from the evening before startDate to endDate, in the main currency:
    // what it was worth then (startValue) and on endDate (endValue), the money moved in (+) or
    // out (-) in between (flows: [{ day, amount }] in date order, see moneyMoved(); moneyAdded:
    // their sum), the gain (endValue - startValue - moneyAdded) and percent, the gain on the
    // money at work (startValue + moneyAdded), null when none was. An account opened in between
    // brings its opening value in on its opening date. An asset account's asset bought in between
    // brings its owned value in on its purchase date, and one sold takes out what it was worth
    // the day before (as Luc counts asset purchases and sales). Flows are converted at endDate's
    // rates; valueBefore(day): what the accounts were worth the evening before `day`, at them too.
    function investedResult(accountList, startDate, endDate) {
      const startDay = dayBefore(startDate);
      const startValuer = valuerOn(startDay);
      const endValuer = valuerOn(endDate);
      const inRange = (date) => Boolean(date) && date >= startDate && date <= endDate;
      const valueOn = (valuer, date) =>
        accountList.reduce((sum, account) => sum + valuer.convert(valuer.accountValue(account, date), account.currency, mainCurrency), 0);
      const flowsByDay = new Map();
      const addFlow = (day, amount) => {
        if (amount) flowsByDay.set(day, (flowsByDay.get(day) || 0) + amount);
      };
      accountList.forEach((account) => {
        const inMain = (amount, currency = account.currency) => endValuer.convert(amount, currency, mainCurrency);
        if (inRange(account.openingDate)) addFlow(account.openingDate, inMain(account.openingValue || 0));
        endValuer
          .transactionsOf(account.id)
          .filter((transaction) => inRange(transaction.date))
          .forEach((transaction) => addFlow(transaction.date, inMain(moneyMoved(account, transaction))));
        if (!isAssetAccount(account)) return;
        (assetsByAccount.get(account.id) || []).forEach((asset) => {
          const history = historyByAsset.get(asset.id) || [];
          if (inRange(asset.purchaseDate)) addFlow(asset.purchaseDate, inMain(assetOwnedValue(asset, history, asset.purchaseDate), asset.currency));
          if (inRange(asset.saleDate)) addFlow(asset.saleDate, -inMain(assetOwnedValue(asset, history, dayBefore(asset.saleDate)), asset.currency));
        });
      });
      const flows = [...flowsByDay.keys()].sort().map((day) => ({ day, amount: flowsByDay.get(day) }));
      const startValue = valueOn(startValuer, startDay);
      const moneyAdded = flows.reduce((sum, flow) => sum + flow.amount, 0);
      const endValue = valueOn(endValuer, endDate);
      const gain = endValue - startValue - moneyAdded;
      const base = startValue + moneyAdded;
      return {
        startDay,
        startValue,
        flows,
        moneyAdded,
        endValue,
        gain,
        percent: base > 0 ? (gain / base) * 100 : null,
        valueBefore: (day) => valueOn(endValuer, dayBefore(day)),
      };
    }

    // The figures of the days from startDate to endDate, in the main currency; `months`
    // ('YYYY-MM') are those whose incomes and planned expenses count.
    //   - Cash flow: income, expenses, surplus (income - expenses) and surplus rate (surplus ÷
    //     income × 100, null without income); saved (as buildPeriod()) and surplus saved (saved ÷
    //     surplus × 100, null without a surplus).
    //   - Investing, the accounts of buildPeriod() still active on endDate: gain is their value on
    //     endDate minus their value on the day before startDate minus the money added in between
    //     (an account opened in between adds its opening value on its opening date); percent is
    //     the gain on that start value plus the money added. withReturns: also the time- and
    //     money-weighted returns (see timeWeightedReturn(), moneyWeightedReturn()), each day
    //     between valued with endDate's rates.
    //   - Wealth on endDate and its change since the day before startDate; null when the
    //     accounts held nothing by then.
    //   - ratesDays: the past days whose rates the figures use (none when they need none);
    //     missingDays: those of them not loaded yet or that could not be.
    function figures(startDate, endDate, months, { withReturns = false } = {}) {
      const startDay = dayBefore(startDate);
      const inRange = (date) => date >= startDate && date <= endDate;

      const income = incomeOf(months);
      const expenses = expensesOf(months);
      const surplus = income - expenses;
      const saved = (data.transactions || [])
        .filter((transaction) => inRange(transaction.date))
        .reduce((sum, transaction) => {
          const account = accountsById.get(transaction.accountId);
          if (!account || account.valueOnly) return sum;
          return sum + toMain(moneyMoved(account, transaction), account.currency);
        }, 0);

      const performanceAccounts = accounts.filter((account) => isActive(account, endDate) && isPerformanceAccount(account));
      const invested = investedResult(performanceAccounts, startDate, endDate);
      const { startValue, flows, moneyAdded, endValue, gain } = invested;
      const performance = { accountCount: performanceAccounts.length, startValue, moneyAdded, endValue, gain, percent: invested.percent };
      if (withReturns) {
        performance.timeWeightedReturn = timeWeightedReturn(startValue, flows, endValue, invested.valueBefore);
        performance.moneyWeightedReturn = moneyWeightedReturn(startDay, startValue, flows, endDate, endValue);
      }

      const wealth = wealthOn(endDate);
      const previousWealth = firstWealthDay != null && firstWealthDay <= startDay ? wealthOn(startDay) : null;
      const ratesDays = needsDayRates ? [startDay, endDate].filter((day) => day !== today) : [];

      return {
        startDate,
        endDate,
        startDay,
        isRunning: endDate === today,
        income,
        expenses,
        surplus,
        surplusRate: income > 0 ? (surplus / income) * 100 : null,
        saved,
        surplusSaved: surplus > 0 ? (saved / surplus) * 100 : null,
        performance,
        netWorth: wealth.netWorth,
        liquidNetWorth: wealth.liquidNetWorth,
        netWorthChange: previousWealth ? changeAgainst(wealth.netWorth, previousWealth.netWorth) : null,
        liquidNetWorthChange: previousWealth ? changeAgainst(wealth.liquidNetWorth, previousWealth.liquidNetWorth) : null,
        ratesDays,
        missingDays: ratesDays.filter((day) => !(ratesByDay && ratesByDay.get(day))),
      };
    }

    return { firstDay, needsDayRates, incomeOf, expensesOf, wealthOn, investedResult, figures };
  }

  // The monthly card: one slide per month, the oldest first: the last 12, or those since the first
  // cash flow month when fewer (none without one), to the month in progress, which runs to today. Each month: { month: 'YYYY-MM', ...the figures of createPerformanceContext() }.
  // rates: today's; ratesByDay: those of past days, see createPerformanceContext().
  function buildMonthlyPerformance(data, rates, ratesByDay, today) {
    const context = createPerformanceContext(data, rates, ratesByDay, today);
    const currentMonth = today.substring(0, 7);
    const months = [];
    const firstMonth = firstCashFlowMonth(data);
    if (firstMonth) {
      const earliest = addMonths(currentMonth, 1 - PERFORMANCE_MONTHS);
      for (let month = firstMonth > earliest ? firstMonth : earliest; month <= currentMonth; month = addMonths(month, 1)) {
        months.push({ month, ...context.figures(month + '-01', month === currentMonth ? today : lastDayOfMonth(month), [month]) });
      }
    }
    return { mainCurrency: data.profile.mainCurrency, months, needsDayRates: context.needsDayRates };
  }

  // The yearly card: one slide per calendar year, the oldest first: the last 5, or those since the
  // year of the first cash flow month when fewer (none without one), to the year in progress,
  // which runs to today. Each year: { year, ...the figures of createPerformanceContext(), with the
  // time- and money-weighted returns }; for the year in progress, incomes and expenses count
  // through the month in progress (monthCount: how many months count). cashFlowChange: against
  // the same months of the year before, { year, monthCount, income, expenses ({ amount, percent }),
  // surplusRatePoints (null without a rate in either year) }; null when the year before is
  // earlier than the first cash flow month's.
  function buildYearlyPerformance(data, rates, ratesByDay, today) {
    const context = createPerformanceContext(data, rates, ratesByDay, today);
    const currentYear = Number(today.substring(0, 4));
    const years = [];
    const firstMonth = firstCashFlowMonth(data);
    if (firstMonth) {
      const firstYear = Number(firstMonth.substring(0, 4));
      for (let year = Math.max(firstYear, currentYear - PERFORMANCE_YEARS + 1); year <= currentYear; year++) {
        const isCurrentYear = year === currentYear;
        const monthCount = isCurrentYear ? Number(today.substring(5, 7)) : MONTHS_IN_YEAR;
        const monthsOf = (someYear) => Array.from({ length: monthCount }, (unused, index) => someYear + '-' + String(index + 1).padStart(2, '0'));
        const result = context.figures(year + '-01-01', isCurrentYear ? today : year + '-12-31', monthsOf(year), { withReturns: true });

        let cashFlowChange = null;
        if (year > firstYear) {
          const previousIncome = context.incomeOf(monthsOf(year - 1));
          const previousExpenses = context.expensesOf(monthsOf(year - 1));
          const previousRate = previousIncome > 0 ? ((previousIncome - previousExpenses) / previousIncome) * 100 : null;
          cashFlowChange = {
            year: year - 1,
            monthCount,
            income: changeAgainst(result.income, previousIncome),
            expenses: changeAgainst(result.expenses, previousExpenses),
            surplusRatePoints: result.surplusRate != null && previousRate != null ? result.surplusRate - previousRate : null,
          };
        }
        years.push({ year, ...result, monthCount, cashFlowChange });
      }
    }
    return { mainCurrency: data.profile.mainCurrency, years, needsDayRates: context.needsDayRates };
  }

  // ==================== Surplus and saved trend ====================

  // The trend goes back 5 years before the month in progress.
  const TREND_MONTHS = 61;
  // Its ranges, in the order of its selector: the year of its latest month, the last 12, 24 and
  // 36 months to its latest month, and all of it.
  const TREND_RANGES = ['ytd', '1y', '2y', '3y', 'max'];
  const TREND_RANGE_MONTHS = { '1y': 12, '2y': 24, '3y': 36 };

  // Luc's SURPLUS AND SAVED TREND: each month of the last 5 years and the month in progress that
  // has income, the oldest first, { month: 'YYYY-MM', income, expenses, surplus, saved } in the
  // main currency at today's rates (as buildPeriod()). Expenses are those planned for the month
  // (see plannedExpenses()), surplus is income - expenses, saved the money that reached the
  // accounts in the month (see moneyMoved(); value-only accounts left out), up to today.
  function buildSurplusTrend(data, rates, today) {
    const mainCurrency = data.profile.mainCurrency;
    const valuer = createValuer(data, rates);
    const toMain = (amount, currency) => valuer.convert(amount, currency, mainCurrency);
    const currentMonth = today.substring(0, 7);
    const firstMonth = addMonths(currentMonth, 1 - TREND_MONTHS);
    const inTrend = (month) => Boolean(month) && month >= firstMonth && month <= currentMonth;

    const incomeByMonth = new Map();
    (data.incomes || [])
      .filter((income) => inTrend(income.month))
      .forEach((income) => incomeByMonth.set(income.month, (incomeByMonth.get(income.month) || 0) + toMain(income.amount, income.currency)));

    const accountsById = new Map((data.accounts || []).map((account) => [account.id, account]));
    const savedByMonth = new Map();
    (data.transactions || [])
      .filter((transaction) => transaction.date && transaction.date <= today && inTrend(transaction.date.substring(0, 7)))
      .forEach((transaction) => {
        const account = accountsById.get(transaction.accountId);
        if (!account || account.valueOnly) return;
        const month = transaction.date.substring(0, 7);
        savedByMonth.set(month, (savedByMonth.get(month) || 0) + toMain(moneyMoved(account, transaction), account.currency));
      });

    const months = [...incomeByMonth.keys()]
      .filter((month) => incomeByMonth.get(month) > 0)
      .sort()
      .map((month) => {
        const income = incomeByMonth.get(month);
        const expenses = plannedExpenses(data.expenses || [], month, toMain);
        return { month, income, expenses, surplus: income - expenses, saved: savedByMonth.get(month) || 0 };
      });
    return { mainCurrency, months, missingRates: valuer.missingRates() };
  }

  // The months of buildSurplusTrend() in a range of TREND_RANGES, counted back from its latest month.
  function trendRange(months, range) {
    if (months.length === 0 || !(range in TREND_RANGE_MONTHS || range === 'ytd')) return months;
    const latest = months[months.length - 1].month;
    const first = range === 'ytd' ? latest.substring(0, 4) + '-01' : addMonths(latest, 1 - TREND_RANGE_MONTHS[range]);
    return months.filter((item) => item.month >= first);
  }

  // The lowest, average and highest surplus and saved of some months; null without months.
  function trendStatistics(months) {
    if (months.length === 0) return null;
    const summary = (values) => ({
      min: Math.min(...values),
      average: values.reduce((sum, value) => sum + value, 0) / values.length,
      max: Math.max(...values),
    });
    return { surplus: summary(months.map((item) => item.surplus)), saved: summary(months.map((item) => item.saved)) };
  }

  // ==================== Forecast ====================

  const FORECAST_MONTHS = 12;

  // Luc's FORECAST: liquid net worth over the next 12 months, compounded from today's with the
  // average monthly return of the liquid accounts over the last 12 whole months (meanReturn),
  // give or take its standard deviation (spread). NEUTRAL grows by the mean each month,
  // PESSIMISTIC by the mean minus the spread and OPTIMISTIC by the mean plus it; a month never
  // loses more than everything.
  //   - Liquid accounts: those counted in net worth and in liquid net worth, still open. A
  //     month's return is their gain on the money at work (see investedResult()); value-only
  //     accounts count in the values but not in the returns (that money is not the user's).
  //     A month with no money at work is left out; without any whole month, the month in
  //     progress stands in.
  //   - history: liquid net worth at the end of each of the 11 months before this one (from the
  //     profile's first data on) and today; initialValue: on initialDate, the end of the month
  //     12 months before this one, null when the profile had no data by then.
  //   - projections: [{ month, pessimistic, neutral, optimistic }] for each of the next 12 months;
  //     projectedValue: the neutral one in 12 months; growth: it against today's, { amount, percent }.
  //   - hasForecast: false without a monthly return or without liquid net worth today.
  //   - ratesDays / missingDays: the past days valued with their own rates (the month ends), and
  //     those not loaded yet or that could not be, see createPerformanceContext().
  function buildForecast(data, rates, ratesByDay, today) {
    const mainCurrency = data.profile.mainCurrency;
    const context = createPerformanceContext(data, rates, ratesByDay, today);
    const currentMonth = today.substring(0, 7);
    const hasDataBy = (date) => context.firstDay != null && context.firstDay <= date;
    const usedDays = new Set();
    const useDay = (day) => {
      if (day !== today) usedDays.add(day);
    };
    const liquidValueOn = (date) => {
      useDay(date);
      return context.wealthOn(date).liquidNetWorth;
    };

    const history = [];
    for (let offset = 1 - FORECAST_MONTHS; offset < 0; offset++) {
      const month = addMonths(currentMonth, offset);
      const date = lastDayOfMonth(month);
      if (hasDataBy(date)) history.push({ month, date, value: liquidValueOn(date) });
    }
    const currentValue = liquidValueOn(today);
    history.push({ month: currentMonth, date: today, value: currentValue });
    const initialDate = lastDayOfMonth(addMonths(currentMonth, -FORECAST_MONTHS));
    const initialValue = hasDataBy(initialDate) ? liquidValueOn(initialDate) : null;

    const isLiquid = (account) => account.includeInNetWorth !== false && account.includeInLiquidNetWorth !== false;
    function returnOf(startDate, endDate) {
      if (!hasDataBy(endDate)) return null;
      const accountList = (data.accounts || []).filter((account) => isActive(account, endDate) && isLiquid(account) && !account.valueOnly);
      if (accountList.length === 0) return null;
      const result = context.investedResult(accountList, startDate, endDate);
      useDay(result.startDay);
      useDay(endDate);
      return result.percent;
    }
    let returns = [];
    for (let offset = -FORECAST_MONTHS; offset < 0; offset++) {
      const month = addMonths(currentMonth, offset);
      const percent = returnOf(month + '-01', lastDayOfMonth(month));
      if (percent != null) returns.push({ month, percent });
    }
    if (returns.length === 0) {
      const percent = returnOf(currentMonth + '-01', today);
      if (percent != null) returns = [{ month: currentMonth, percent }];
    }

    const ratesDays = context.needsDayRates ? [...usedDays].sort() : [];
    const result = {
      mainCurrency,
      hasForecast: returns.length > 0 && currentValue > 0,
      history,
      initialDate,
      initialValue,
      currentValue,
      returns,
      ratesDays,
      missingDays: ratesDays.filter((day) => !(ratesByDay && ratesByDay.get(day))),
    };
    if (!result.hasForecast) return result;

    const fractions = returns.map((item) => item.percent / 100);
    const mean = fractions.reduce((sum, value) => sum + value, 0) / fractions.length;
    const spread = Math.sqrt(fractions.reduce((sum, value) => sum + (value - mean) * (value - mean), 0) / fractions.length);
    const projections = [];
    let pessimistic = currentValue;
    let neutral = currentValue;
    let optimistic = currentValue;
    for (let offset = 1; offset <= FORECAST_MONTHS; offset++) {
      pessimistic *= Math.max(0, 1 + mean - spread);
      neutral *= Math.max(0, 1 + mean);
      optimistic *= 1 + mean + spread;
      projections.push({ month: addMonths(currentMonth, offset), pessimistic, neutral, optimistic });
    }
    const growth = neutral - currentValue;
    return {
      ...result,
      meanReturn: mean * 100,
      spread: spread * 100,
      projections,
      projectedValue: neutral,
      growth: { amount: growth, percent: (growth / currentValue) * 100 },
    };
  }

  // ==================== Goals ====================

  // data: { profile, accounts, transactions, assets, assetHistory, goals } as the API sends
  // them. Goals are funded in priority order (1 first; the same priority: the oldest first),
  // as in Luc: each goal takes its share of each of its accounts, in the order of its
  // allocations, from what the goals before it left, until its target is met. An account's
  // value counts in the main currency, today; a closed (disabled) account and one worth less
  // than nothing give nothing.
  // Per goal: `available` is what its shares of the accounts come to (what Luc shows as
  // ACTUAL), `funded` what it takes (never more than the target), `percent` the available
  // part of the target (at most 100), `difference` available minus target, `reached` when
  // available meets the target. Per allocation: the account's value left before this goal,
  // what the share comes to, what the goal takes and what is left of the account after it.
  function buildGoals(data, rates, today) {
    const mainCurrency = data.profile.mainCurrency;
    const valuer = createValuer(data, rates);
    const accountsById = new Map((data.accounts || []).map((account) => [account.id, account]));
    const remaining = new Map();
    (data.accounts || []).forEach((account) => {
      const value = isActive(account, today) ? valuer.convert(valuer.accountValue(account, today), account.currency, mainCurrency) : 0;
      remaining.set(account.id, Math.max(0, value));
    });

    const orderOf = (goal) => (goal.priority == null ? Infinity : goal.priority);
    const ordered = [...(data.goals || [])].sort((first, second) => orderOf(first) - orderOf(second) || first.id - second.id);

    const goals = ordered.map((goal, index) => {
      const target = goal.target || 0;
      let funded = 0;
      let available = 0;
      const allocations = (goal.allocations || []).map((allocation) => {
        const account = accountsById.get(allocation.accountId) || null;
        const accountValue = remaining.get(allocation.accountId) || 0;
        const share = accountValue * ((allocation.sharePercent || 0) / 100);
        available += share;
        const taken = Math.max(0, Math.min(share, target - funded));
        funded += taken;
        remaining.set(allocation.accountId, accountValue - taken);
        return {
          accountId: allocation.accountId,
          accountName: account ? account.name : 'Account #' + allocation.accountId,
          closed: Boolean(account && !isActive(account, today)),
          sharePercent: allocation.sharePercent || 0,
          accountValue,
          available: share,
          taken,
          left: accountValue - taken,
        };
      });
      return {
        id: goal.id,
        name: goal.name,
        priority: goal.priority,
        place: index + 1,
        target,
        available,
        funded,
        percent: target > 0 ? Math.min(100, (available / target) * 100) : 0,
        difference: available - target,
        reached: target > 0 && available >= target,
        allocations,
      };
    });

    const allocatedIds = new Set(ordered.flatMap((goal) => (goal.allocations || []).map((allocation) => allocation.accountId)));
    const foreignAssetAccountIds = new Set(
      (data.assets || []).filter((asset) => asset.currency !== (accountsById.get(asset.accountId) || {}).currency).map((asset) => asset.accountId),
    );
    const needsRates = (data.accounts || []).some(
      (account) => allocatedIds.has(account.id) && (account.currency !== mainCurrency || isMetalAccount(account) || foreignAssetAccountIds.has(account.id)),
    );

    return {
      mainCurrency,
      goals,
      totalTarget: goals.reduce((sum, goal) => sum + goal.target, 0),
      totalFunded: goals.reduce((sum, goal) => sum + goal.funded, 0),
      reachedCount: goals.filter((goal) => goal.reached).length,
      needsRates,
      missingRates: valuer.missingRates(),
      missingMetalPrice: valuer.missingMetalPrice(),
    };
  }

  return {
    ACCOUNT_TYPES,
    PERIODS,
    LONG_PERIODS,
    HISTORY_POINTS,
    recordedBalance,
    metalGrams,
    assetOwnedValue,
    periodStart,
    periodStartDay,
    historyDays,
    buildDashboard,
    buildPeriod,
    buildInvestmentPerformance,
    buildPortfolioHistory,
    holdingsOf,
    buildPortfolios,
    yearlyCost,
    buildIncomeYear,
    buildExpenseYear,
    buildMonthlyPerformance,
    buildYearlyPerformance,
    TREND_RANGES,
    buildSurplusTrend,
    trendRange,
    trendStatistics,
    buildForecast,
    buildGoals,
  };
})();
