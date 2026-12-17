/* ===== Max valuation (max/js/valuation.js) =====
 *
 * Turns a profile's facts, as the LibertyFinance API stores them, into what the
 * dashboard shows: what each account is worth today, net worth, liquid net worth,
 * the split by portfolio and by account type (buildDashboard()), and the cash flow and
 * investment performance of a period such as YTD (buildPeriod()). The API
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
  const PERIOD_MONTHS = { '3m': 3, '6m': 6, '1y': 12 };

  // First day of a period that ends today: YTD starts on 1 January; 3M, 6M and 1Y are that
  // many calendar months, this one included (3M on 18 December: 1 October to 18 December).
  function periodStart(period, today) {
    const year = Number(today.substring(0, 4));
    if (period === 'ytd') return year + '-01-01';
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
  function periodStartDay(period, today) {
    return dayBefore(periodStart(period, today));
  }

  // Expenses planned for a month ('YYYY-MM'), converted by toMain(amount, currency): monthly
  // ones in full, yearly ones in their payment month, or a twelfth every month when they have none.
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
    const startDate = periodStart(period, today);
    const startDay = periodStartDay(period, today);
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

  return { ACCOUNT_TYPES, PERIODS, recordedBalance, metalGrams, assetOwnedValue, periodStart, periodStartDay, buildDashboard, buildPeriod };
})();
