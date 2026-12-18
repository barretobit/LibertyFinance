/* ===== Max valuation (max/js/valuation.js) =====
 *
 * Turns a profile's facts, as the LibertyFinance API stores them, into what the
 * dashboard shows: what each account is worth today, net worth, liquid net worth,
 * the split by portfolio and by account type (buildDashboard()), the cash flow and
 * investment performance of a period such as YTD (buildPeriod()), the performance of each
 * investment account over a period (buildInvestmentPerformance()), what each
 * portfolio was worth through a period, for its small chart (buildPortfolioHistory()), the
 * incomes and planned expenses of a year (buildIncomeYear(), buildExpenseYear()), and the
 * figures of each of the last months and years, for the monthly and yearly cards
 * (buildMonthlyPerformance(), buildYearlyPerformance()). The API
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
    const startDate = periodStart(period, today);
    const startDay = periodStartDay(period, today);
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
    const days = historyDays(periodStartDay(period, today), today);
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

  // The monthly card goes back 12 months before the month in progress, the yearly card 4 years
  // before the year in progress; neither goes back before the profile's first data.
  const PERFORMANCE_MONTHS = 13;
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
    // Past days need rates of their own only when something is in another currency or is metal.
    const needsDayRates =
      accounts.some((account) => account.currency !== mainCurrency || isMetalAccount(account)) || (data.assets || []).some((asset) => asset.currency !== mainCurrency);
    const firstDay = firstDataDay(data);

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
    //   - Wealth on endDate and its change since the day before startDate; null when the profile
    //     had no data by then.
    //   - ratesDays: the past days whose rates the figures use (none when they need none);
    //     missingDays: those of them not loaded yet or that could not be.
    function figures(startDate, endDate, months, { withReturns = false } = {}) {
      const startDay = dayBefore(startDate);
      const startValuer = valuerOn(startDay);
      const endValuer = valuerOn(endDate);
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
      const valueOn = (valuer, date) =>
        performanceAccounts.reduce((sum, account) => sum + valuer.convert(valuer.accountValue(account, date), account.currency, mainCurrency), 0);
      const flowsByDay = new Map();
      const addFlow = (day, amount) => {
        if (amount) flowsByDay.set(day, (flowsByDay.get(day) || 0) + amount);
      };
      performanceAccounts.forEach((account) => {
        const inMain = (amount) => endValuer.convert(amount, account.currency, mainCurrency);
        if (inRange(account.openingDate)) addFlow(account.openingDate, inMain(account.openingValue || 0));
        endValuer
          .transactionsOf(account.id)
          .filter((transaction) => inRange(transaction.date))
          .forEach((transaction) => addFlow(transaction.date, inMain(moneyMoved(account, transaction))));
      });
      const flows = [...flowsByDay.keys()].sort().map((day) => ({ day, amount: flowsByDay.get(day) }));
      const startValue = valueOn(startValuer, startDay);
      const moneyAdded = flows.reduce((sum, flow) => sum + flow.amount, 0);
      const endValue = valueOn(endValuer, endDate);
      const gain = endValue - startValue - moneyAdded;
      const base = startValue + moneyAdded;
      const performance = { accountCount: performanceAccounts.length, startValue, moneyAdded, endValue, gain, percent: base > 0 ? (gain / base) * 100 : null };
      if (withReturns) {
        performance.timeWeightedReturn = timeWeightedReturn(startValue, flows, endValue, (day) => valueOn(endValuer, dayBefore(day)));
        performance.moneyWeightedReturn = moneyWeightedReturn(startDay, startValue, flows, endDate, endValue);
      }

      const wealth = wealthOn(endDate);
      const previousWealth = firstDay != null && firstDay <= startDay ? wealthOn(startDay) : null;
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

    return { firstDay, needsDayRates, incomeOf, expensesOf, figures };
  }

  // The monthly card: one slide per month, the oldest first, from 12 months before the month in
  // progress (or from the profile's first month with data, when later) to the month in progress,
  // which runs to today. Each month: { month: 'YYYY-MM', ...the figures of createPerformanceContext() }.
  // rates: today's; ratesByDay: those of past days, see createPerformanceContext().
  function buildMonthlyPerformance(data, rates, ratesByDay, today) {
    const context = createPerformanceContext(data, rates, ratesByDay, today);
    const currentMonth = today.substring(0, 7);
    const months = [];
    if (context.firstDay) {
      const earliest = addMonths(currentMonth, 1 - PERFORMANCE_MONTHS);
      const firstMonth = context.firstDay.substring(0, 7);
      for (let month = firstMonth > earliest ? firstMonth : earliest; month <= currentMonth; month = addMonths(month, 1)) {
        months.push({ month, ...context.figures(month + '-01', month === currentMonth ? today : lastDayOfMonth(month), [month]) });
      }
    }
    return { mainCurrency: data.profile.mainCurrency, months, needsDayRates: context.needsDayRates };
  }

  // The yearly card: one slide per calendar year, the oldest first, from 4 years before the year
  // in progress (or from the profile's first year with data, when later) to the year in progress,
  // which runs to today. Each year: { year, ...the figures of createPerformanceContext(), with the
  // time- and money-weighted returns }; for the year in progress, incomes and expenses count
  // through the month in progress (monthCount: how many months count). cashFlowChange: against
  // the same months of the year before, { year, monthCount, income, expenses ({ amount, percent }),
  // surplusRatePoints (null without a rate in either year) }; null when the profile had no data
  // by the end of the year before.
  function buildYearlyPerformance(data, rates, ratesByDay, today) {
    const context = createPerformanceContext(data, rates, ratesByDay, today);
    const currentYear = Number(today.substring(0, 4));
    const years = [];
    if (context.firstDay) {
      const firstYear = Math.max(Number(context.firstDay.substring(0, 4)), currentYear - PERFORMANCE_YEARS + 1);
      for (let year = firstYear; year <= currentYear; year++) {
        const isCurrentYear = year === currentYear;
        const monthCount = isCurrentYear ? Number(today.substring(5, 7)) : MONTHS_IN_YEAR;
        const monthsOf = (someYear) => Array.from({ length: monthCount }, (unused, index) => someYear + '-' + String(index + 1).padStart(2, '0'));
        const result = context.figures(year + '-01-01', isCurrentYear ? today : year + '-12-31', monthsOf(year), { withReturns: true });

        let cashFlowChange = null;
        if (context.firstDay <= result.startDay) {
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

  return {
    ACCOUNT_TYPES,
    PERIODS,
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
    yearlyCost,
    buildIncomeYear,
    buildExpenseYear,
    buildMonthlyPerformance,
    buildYearlyPerformance,
  };
})();
