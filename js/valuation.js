/* ===== Max valuation (js/valuation.js) =====
 *
 * Turns a user's facts, as the LibertyFinance API stores them, into what the
 * dashboard shows: what each account is worth today, net worth, liquid net worth,
 * the split by portfolio and by account type (buildDashboard()), the cash flow and
 * investment performance of a period such as YTD (buildPeriod()), the performance of each
 * investment account over a period (buildInvestmentPerformance()), added up per portfolio
 * (portfolioGains()), what each
 * portfolio was worth through a period, for its small chart (buildPortfolioHistory()), each
 * portfolio's accounts, the shares they hold and its split by account type and currency, for
 * the portfolios page (buildPortfolios(), holdingsOf()), the
 * incomes and planned expenses of a year (buildIncomeYear(), buildExpenseYear()), and the
 * figures of each of the last months and years, for the monthly and yearly cards
 * (buildMonthlyPerformance(), buildYearlyPerformance()), each month's surplus and saved over the
 * last 5 years (buildSurplusTrend()), liquid net worth or net worth projected over the next months from past
 * returns and the surplus expected
 * (buildForecast()), and how far each savings goal is funded (buildGoals()) and when it is likely
 * to be reached (buildGoalForecast()). The API
 * keeps only facts (opening values, transactions, assets); every balance is computed
 * here. No page access: plain functions, tested in tests/max-valuation.test.js.
 *
 * What an account is worth today, in its own currency:
 *   - Cash, Investment, Retirement: the opening value, moved by deposits (+) and
 *     withdrawals (-), and set by each valuation, in date order. Buys and sells of
 *     shares move money inside the account, so they do not change its value.
 *   - Precious Metal: the grams held (opening grams plus buys minus sells) times
 *     today's market price; without one, the price of the latest trade.
 *   - Investment with automatic values (automaticValues): the shares held (buys minus sells) times
 *     today's market price; without one, the price of the latest trade. Values typed before the
 *     account became automatic stay as its history (see sharesCountFrom()).
 *   The opening value and opening grams count from the account's opening date on:
 *   before it, the account was not tracked yet. They are what the user already had: the starting
 *   point, never a gain, money saved or a rise in net worth (see openingWorth(), startedWith()).
 *   - Real Estate, Tangible Asset: the assets not sold yet, each its owned share of
 *     its value net of the mortgages still owed (see assetOwnedValue()).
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

  // An investment account worth its shares at their market price, not a value typed in.
  function isShareAccount(account) {
    return account.type === 'Investment Account' && Boolean(account.automaticValues);
  }

  // Worth what the market says, so its value on a day needs the prices of that day.
  function isMarketAccount(account) {
    return isMetalAccount(account) || isShareAccount(account);
  }

  function isTrade(transaction) {
    return transaction.type === 'buy' || transaction.type === 'sell';
  }

  // Metal that was a gift: a buy that cost nothing. Its price is the market's of that day.
  function isGift(transaction) {
    return transaction.type === 'buy' && !transaction.symbol && !transaction.amount;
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

  // The day from which a share account (isShareAccount()) is worth its shares: null while it has no
  // trade (its recorded balance counts), '' when it never held anything but shares. An account that
  // was updated by hand before keeps those values as its history: its shares count from the last
  // value or money entered by hand, or from its first trade when that is later. They were bought
  // with money already in it, so trades up to that day move none (see moneyMoved()).
  function sharesCountFrom(account, transactions) {
    const trades = transactions.filter((transaction) => isTrade(transaction) && transaction.symbol);
    if (trades.length === 0) return null;
    const manualDays = transactions.filter((transaction) => !isTrade(transaction)).map((transaction) => transaction.date);
    if (account.openingValue > 0) manualDays.push(account.openingDate);
    if (manualDays.length === 0) return '';
    const firstTradeDay = trades.map((transaction) => transaction.date).sort()[0];
    return [...manualDays, firstTradeDay].sort().pop();
  }

  // The price of the latest trade of a share on or before `date`; 0 without any.
  function lastTradePrice(transactions, symbol, date) {
    const trades = transactions.filter((transaction) => isTrade(transaction) && transaction.symbol === symbol && transaction.unitPrice > 0 && transaction.date <= date).sort(compareTransactions);
    return trades.length ? trades[trades.length - 1].unitPrice : 0;
  }

  // The latest history entry of a kind ('value' or 'mortgage') on or before `date`, or null.
  function latestHistory(history, kind, date) {
    return history
      .filter((entry) => entry.kind === kind && entry.date <= date)
      .reduce((latest, entry) => (!latest || entry.date > latest.date || (entry.date === latest.date && entry.id > latest.id) ? entry : latest), null);
  }

  // The monthly payments made from `startDate` to `date`: one each month, on the day of startDate
  // (on the last day of a month without it).
  function paymentsBetween(startDate, date) {
    const [startYear, startMonth, startDay] = startDate.split('-').map(Number);
    const [year, month, day] = date.split('-').map(Number);
    const paymentDay = Math.min(startDay, new Date(Date.UTC(year, month, 0)).getUTCDate());
    return Math.max(0, (year - startYear) * 12 + month - startMonth - (day < paymentDay ? 1 : 0));
  }

  // What is left of `amount` after some monthly payments, each of them the interest (ratePercent a
  // year) and a part of the loan. Never below 0, and never more than before: a payment smaller than
  // the interest leaves it as it is.
  function owedAfter(amount, ratePercent, monthlyPayment, payments) {
    const monthlyRate = (ratePercent || 0) / 1200;
    const growth = Math.pow(1 + monthlyRate, payments);
    const paid = monthlyRate > 0 ? (monthlyPayment * (growth - 1)) / monthlyRate : monthlyPayment * payments;
    return Math.min(amount, Math.max(0, amount * growth - paid));
  }

  // What is owed of one loan on `date`, from its asset's history: nothing before its first balance,
  // then the latest balance. A loan that goes down (goesDown) does so by itself after its latest
  // balance, by its rate and payment, and in a straight line between two balances, so that a new
  // rate or payment changes nothing before the latest one.
  function loanOwed(loan, history, date) {
    const balances = history.filter((entry) => entry.kind === 'mortgage' && entry.loanId === loan.id);
    const latest = latestHistory(balances, 'mortgage', date);
    if (!latest) return 0;
    if (!loan.goesDown) return latest.amount;
    const next = balances.filter((entry) => entry.date > date).reduce((first, entry) => (!first || entry.date < first.date ? entry : first), null);
    if (!next) return owedAfter(latest.amount, loan.ratePercent, loan.monthlyPayment, paymentsBetween(latest.date, date));
    if (next.amount >= latest.amount) return latest.amount;
    return latest.amount - (latest.amount - next.amount) * (yearsBetween(latest.date, date) / yearsBetween(latest.date, next.date));
  }

  // What is owed of all the loans of an asset. One without loans can still have a mortgage from
  // before there were any: the latest dated one, else the mortgage at purchase.
  function mortgageOwed(asset, history, date, loans) {
    if (loans.length > 0) return sumOf(loans.map((loan) => loanOwed(loan, history, date)));
    const mortgageEntry = latestHistory(history, 'mortgage', date);
    return mortgageEntry ? mortgageEntry.amount : asset.mortgageAtPurchase || 0;
  }

  // Owned value of an asset on `date`, in the asset's currency: the owned share of its full
  // value minus the mortgages still owed (mortgageOwed(); loans: the asset's own). Zero before the purchase and from the sale on.
  // The full value starts from the latest dated value (else the purchase value, on the
  // purchase date) and moves by DepreciationPercent a year, straight line, never below zero
  // (a negative percent is a rise in value).
  function assetOwnedValue(asset, history, date, loans = []) {
    if (asset.purchaseDate > date || (asset.saleDate && asset.saleDate <= date)) return 0;
    const valuation = latestHistory(history, 'value', date);
    const startValue = valuation ? valuation.amount : asset.purchaseValue || 0;
    const startDate = valuation ? valuation.date : asset.purchaseDate;
    const fullValue = startValue * Math.max(0, 1 - ((asset.depreciationPercent || 0) / 100) * yearsBetween(startDate, date));
    return (fullValue - mortgageOwed(asset, history, date, loans)) * ((asset.ownershipPercent == null ? 100 : asset.ownershipPercent) / 100);
  }

  // ==================== Valuing with one set of rates ====================

  // Values the user's accounts with one set of rates (MaxMarket.createRates(), or null
  // while they load). An amount without a rate counts 1:1; once there are rates, a currency
  // that has none is remembered (missingRates), and so is a metal or a share without a price.
  function createValuer(data, rates) {
    const missingRates = new Set();
    const missingSharePrices = new Set();
    let missingMetalPrice = false;
    const sharesCountFromById = new Map();
    const transactionsByAccount = groupBy(data.transactions || [], 'accountId');
    const assetsByAccount = groupBy(data.assets || [], 'accountId');
    const historyByAsset = groupBy(data.assetHistory || [], 'assetId');
    const loansByAsset = groupBy(data.loans || [], 'assetId');

    // The owned value of an asset on `date`, in its own currency.
    function assetValue(asset, date) {
      return assetOwnedValue(asset, historyByAsset.get(asset.id) || [], date, loansByAsset.get(asset.id) || []);
    }

    function convert(amount, fromCurrency, toCurrency) {
      if (fromCurrency === toCurrency) return amount;
      const factor = rates ? rates.rate(fromCurrency, toCurrency) : null;
      if (factor != null) return amount * factor;
      if (rates) [fromCurrency, toCurrency].filter((currency) => !rates.knows(currency)).forEach((currency) => missingRates.add(currency));
      return amount;
    }

    function sharesFrom(account) {
      if (!sharesCountFromById.has(account.id)) sharesCountFromById.set(account.id, sharesCountFrom(account, transactionsByAccount.get(account.id) || []));
      return sharesCountFromById.get(account.id);
    }

    // The price of a share in the account's currency: the market's, else that of its latest trade.
    function sharePrice(account, symbol, date) {
      const marketPrice = rates ? rates.sharePrice(symbol, account.currency) : null;
      if (marketPrice != null) return marketPrice;
      missingSharePrices.add(symbol);
      return lastTradePrice(transactionsByAccount.get(account.id) || [], symbol, date);
    }

    // What the account is worth on `date`, in its own currency (see the top of this file).
    // Metals and shares are priced with the rates' prices.
    function accountValue(account, date) {
      const transactions = transactionsByAccount.get(account.id) || [];
      if (isAssetAccount(account)) {
        return (assetsByAccount.get(account.id) || []).reduce(
          (sum, asset) => sum + convert(assetValue(asset, date), asset.currency, account.currency),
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
      if (isShareAccount(account) && sharesFrom(account) != null && date >= sharesFrom(account)) {
        return sumOf(holdingsOf(transactions, date).map((holding) => holding.shares * sharePrice(account, holding.symbol, date)));
      }
      return recordedBalance(account, transactions, date);
    }

    // Money a transaction moves into (+) or out of (-) its account, in the account's currency:
    // deposits in and withdrawals out, and what an account valued by the market bought (in) and
    // sold (out). In the other accounts a share trade moves money inside the account; a valuation
    // states a value: neither moves any. A gift (isGift()) comes in with what it was worth that day.
    function moneyMoved(account, transaction) {
      const amount = isGift(transaction) ? Math.abs((transaction.quantity || 0) * (transaction.unitPrice || 0)) : Math.abs(transaction.amount || 0);
      if (transaction.type === 'deposit') return amount;
      if (transaction.type === 'withdrawal') return -amount;
      const isMoved = isTrade(transaction) && (isMetalAccount(account) || (isShareAccount(account) && sharesFrom(account) != null && transaction.date > sharesFrom(account)));
      if (!isMoved) return 0;
      return transaction.type === 'buy' ? amount : -amount;
    }

    // The part of it the user saved: a gift is none.
    function moneySaved(account, transaction) {
      return isGift(transaction) ? 0 : moneyMoved(account, transaction);
    }

    // What an account held when it was opened, in its own currency: its opening value, or for metal
    // without one, what its opening grams are worth at these rates.
    function openingWorth(account) {
      if (!isMetalAccount(account)) return account.openingValue || 0;
      const marketPrice = rates ? rates.metalPerGram(account.metalType, account.currency) : null;
      // Without grams it is worth nothing, whatever value was entered.
      if (marketPrice != null && !(account.openingQuantity > 0)) return 0;
      return account.openingValue || (account.openingQuantity || 0) * (marketPrice || 0);
    }

    return {
      convert,
      accountValue,
      assetValue,
      sharePrice,
      moneyMoved,
      moneySaved,
      openingWorth,
      assetsOf: (accountId) => assetsByAccount.get(accountId) || [],
      transactionsOf: (accountId) => transactionsByAccount.get(accountId) || [],
      missingRates: () => [...missingRates].sort(),
      missingMetalPrice: () => Boolean(rates) && missingMetalPrice,
      missingSharePrices: () => (rates ? [...missingSharePrices].sort() : []),
    };
  }

  // What the user already had of what `accountList` came to hold from startDate to endDate, in the
  // main currency: the opening worth of the accounts opened then, and the owned value of the assets
  // bought then but before the user had any account (firstDay, see firstAccountDay()), such as a
  // car bought in March by someone who starts in December. It only came under the app's eyes, so
  // net worth did not rise by it.
  function startedWith(accountList, startDate, endDate, valuer, mainCurrency, firstDay) {
    const inRange = (date) => Boolean(date) && date >= startDate && date <= endDate;
    return accountList.reduce((sum, account) => {
      if (!isAssetAccount(account)) return inRange(account.openingDate) ? sum + valuer.convert(valuer.openingWorth(account), account.currency, mainCurrency) : sum;
      return valuer
        .assetsOf(account.id)
        .filter((asset) => inRange(asset.purchaseDate) && firstDay && asset.purchaseDate < firstDay && !(asset.saleDate && asset.saleDate <= endDate))
        .reduce((assetSum, asset) => assetSum + valuer.convert(valuer.assetValue(asset, asset.purchaseDate), asset.currency, mainCurrency), sum);
    }, 0);
  }

  // Accounts whose result is investment performance: TrackPerformance on, not value-only
  // (others pay into it) and not valued from assets (a home or a car is no investment).
  function isPerformanceAccount(account) {
    return account.trackPerformance !== false && !account.valueOnly && !isAssetAccount(account);
  }

  // ==================== Dashboard ====================

  // data: { user, portfolios, accounts, transactions, assets, assetHistory, loans, incomes, expenses }
  // as the API sends them; rates: MaxMarket.createRates() or null while they load;
  // today: 'YYYY-MM-DD' (the user's day).
  function buildDashboard(data, rates, today) {
    const mainCurrency = data.user.mainCurrency;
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

    // Rates only matter when something is in another currency or is priced by the market.
    const needsRates =
      activeAccounts.some((account) => account.currency !== mainCurrency || isMarketAccount(account)) ||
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
      missingSharePrices: valuer.missingSharePrices(),
    };
  }

  // ==================== Period ====================

  // The periods the dashboard offers, in the order of its selector.
  const PERIODS = ['ytd', '3m', '6m', '1y'];
  // The longer periods of the portfolios page's chart, after PERIODS.
  const LONG_PERIODS = ['3y', '5y', 'max'];
  const PERIOD_MONTHS = { '3m': 3, '6m': 6, '1y': 12, '3y': 36, '5y': 60 };

  // The first day the user's accounts hold anything: the earliest opening date or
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

  // The year whose planned expenses count for `year`: that year, or while it has no plan yet, the
  // latest one before it that has (planYear; null without any), without its one-off ones. So a new
  // year goes on with the plan of the old one until it gets its own.
  function planFor(expenses, year) {
    const planYears = expenses.map((expense) => expense.year).filter((planYear) => planYear && planYear <= year);
    if (planYears.length === 0) return { planYear: null, expenses: [] };
    const planYear = Math.max(...planYears);
    const ofYear = expenses.filter((expense) => expense.year === planYear);
    return { planYear, expenses: planYear === year ? ofYear : ofYear.filter((expense) => expense.frequency !== 'once') };
  }

  // The expenses that count in a month ('YYYY-MM'), see planFor() and plannedExpenses().
  function countedExpenses(expenses, month, toMain) {
    const plan = planFor(expenses, Number(month.substring(0, 4)));
    return plan.planYear ? plannedExpenses(plan.expenses, plan.planYear + month.substring(4), toMain) : 0;
  }

  // Of some months, those whose expenses count: from the first income on. A plan is of a whole year,
  // so for someone who starts in December the rent of January to November would count against one
  // salary. All of them without any income.
  function expenseMonths(data, months) {
    const incomeMonths = (data.incomes || []).map((income) => income.month).filter(Boolean);
    if (incomeMonths.length === 0) return months;
    const first = incomeMonths.reduce((earliest, month) => (month < earliest ? month : earliest));
    return months.filter((month) => month >= first);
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
  //   - Income: recorded for the period's months. Expenses: planned for them, from the first income
  //     on (expenseMonths()). planYear, yearWithoutPlan: the year whose plan stands in for this one,
  //     which has none yet (planFor()), or null.
  //   - Saved: money that reached the accounts from the first day to today (see the valuer's
  //     moneyMoved()). Value-only accounts are left out: that money is not the user's.
  //   - Savings rate: what is left of income after expenses, (income - expenses) ÷ income × 100,
  //     as Luc's surplus rate; null without income.
  //   - Investment performance of the performance accounts (see isPerformanceAccount()): gain is
  //     their value today minus their value the day before the period minus the money added
  //     since; percent is the gain on that start value plus the money added. An account opened
  //     during the period brings its opening value in as start value: neither added nor gained.
  function buildPeriod(data, period, rates, startRates, today) {
    const mainCurrency = data.user.mainCurrency;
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
    const expenses = expenseMonths(data, months).reduce((sum, month) => sum + countedExpenses(data.expenses || [], month, toMain), 0);
    const currentYear = Number(today.substring(0, 4));
    const { planYear, expenses: standIns } = planFor(data.expenses || [], currentYear);
    const hasStandIn = planYear !== currentYear && standIns.length > 0;

    const accountsById = new Map((data.accounts || []).map((account) => [account.id, account]));
    const saved = (data.transactions || []).filter(inPeriod).reduce((sum, transaction) => {
      const account = accountsById.get(transaction.accountId);
      if (!account || account.valueOnly) return sum;
      return sum + toMain(valuer.moneySaved(account, transaction), account.currency);
    }, 0);

    const performanceAccounts = (data.accounts || []).filter((account) => isActive(account, today) && isPerformanceAccount(account));
    let startValue = 0;
    let moneyAdded = 0;
    let endValue = 0;
    performanceAccounts.forEach((account) => {
      startValue += startValuer.convert(startValuer.accountValue(account, startDay), account.currency, mainCurrency);
      if (account.openingDate >= startDate && account.openingDate <= today) startValue += toMain(valuer.openingWorth(account), account.currency);
      moneyAdded += valuer
        .transactionsOf(account.id)
        .filter(inPeriod)
        .reduce((sum, transaction) => sum + toMain(valuer.moneyMoved(account, transaction), account.currency), 0);
      endValue += toMain(valuer.accountValue(account, today), account.currency);
    });
    const gain = endValue - startValue - moneyAdded;
    const base = startValue + moneyAdded;
    const needsStartRates = performanceAccounts.some((account) => account.currency !== mainCurrency || isMarketAccount(account));

    return {
      period,
      startDate,
      startDay,
      endDate: today,
      income,
      expenses,
      planYear: hasStandIn ? planYear : null,
      yearWithoutPlan: hasStandIn ? currentYear : null,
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
  // Only accounts priced by the market need rates for this: their start value uses the prices of
  // startRates (the day before the period, MaxMarket.loadOn()); null: today's stands in, and
  // startRatesMissing says so. Highest gain first, compared in the main currency at today's
  // rates (gainInMain), so accounts in other currencies sort among the others.
  function buildInvestmentPerformance(data, period, rates, startRates, today) {
    const mainCurrency = data.user.mainCurrency;
    const startDate = periodStart(period, today, data);
    const startDay = periodStartDay(period, today, data);
    const valuer = createValuer(data, rates);
    const startValuer = createValuer(data, startRates || rates);
    const inPeriod = (transaction) => transaction.date >= startDate && transaction.date <= today;
    const performanceAccounts = (data.accounts || []).filter((account) => isActive(account, today) && isPerformanceAccount(account));

    const accounts = performanceAccounts
      .map((account) => {
        let startValue = startValuer.accountValue(account, startDay);
        if (account.openingDate >= startDate && account.openingDate <= today) startValue += valuer.openingWorth(account);
        const moneyAdded = valuer
          .transactionsOf(account.id)
          .filter(inPeriod)
          .reduce((sum, transaction) => sum + valuer.moneyMoved(account, transaction), 0);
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
    const needsStartRates = performanceAccounts.some(isMarketAccount);

    return { period, startDate, startDay, endDate: today, accounts, needsStartRates, startRatesMissing: needsStartRates && !startRates };
  }

  // What the accounts of each portfolio gained together, from a buildInvestmentPerformance():
  // a Map of portfolio id to { accounts, gain, base }, both in the main currency (base: what
  // a percent counts on). Money moved in or out is no gain. A portfolio without an account
  // that tracks its performance is not in it.
  function portfolioGains(data, performance) {
    const portfolioIds = new Map((data.accounts || []).map((account) => [account.id, account.portfolioId]));
    const gains = new Map();
    performance.accounts.forEach((account) => {
      const portfolioId = portfolioIds.get(account.id);
      const portfolio = gains.get(portfolioId) || { accounts: [], gain: 0, base: 0 };
      portfolio.accounts.push(account);
      portfolio.gain += account.gainInMain;
      portfolio.base += account.baseInMain;
      gains.set(portfolioId, portfolio);
    });
    return gains;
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
  //   { points: [{ date, value, started }], startValue, endValue, started, change, percent }
  // started is what the user already had of what came in since the first point (startedWith()):
  // change is endValue minus startValue minus started; percent is that change on startValue plus
  // started, null when they are zero or less. The portfolios are those of buildDashboard(): with an account
  // still active today. Their value is buildDashboard()'s on every day: the accounts in net
  // worth, each from its opening date until it is disabled.
  // Every day is valued with today's exchange rates (rates), so the line shows what changed in the
  // accounts, not in the currencies. Metals and shares count at the price of each day once
  // closesOn (MaxMarket.loadPriceHistory()) is there; without it, at today's.
  function buildPortfolioHistory(data, period, rates, today, closesOn = null) {
    const mainCurrency = data.user.mainCurrency;
    const valuerToday = createValuer(data, rates);
    const days = historyDays(periodStartDay(period, today, data), today);
    const valuers = new Map(days.map((date) => [date, rates && closesOn && date !== today ? createValuer(data, rates.withCloses(closesOn(date))) : valuerToday]));
    const accountsByPortfolio = groupBy(data.accounts || [], 'portfolioId');
    const startDate = periodStart(period, today, data);
    const firstDay = firstAccountDay(data);
    const histories = new Map();

    (data.portfolios || []).forEach((portfolio) => {
      const accounts = accountsByPortfolio.get(portfolio.id) || [];
      if (!accounts.some((account) => isActive(account, today))) return;
      const counted = accounts.filter((account) => account.includeInNetWorth !== false);
      const points = days.map((date) => ({
        date,
        value: counted
          .filter((account) => isActive(account, date))
          .reduce((sum, account) => sum + valuerToday.convert(valuers.get(date).accountValue(account, date), account.currency, mainCurrency), 0),
        started: startedWith(counted.filter((account) => isActive(account, date)), startDate, date, valuerToday, mainCurrency, firstDay),
      }));
      const startValue = points[0].value;
      const { value: endValue, started } = points[points.length - 1];
      const change = endValue - startValue - started;
      const base = startValue + started;
      histories.set(portfolio.id, { points, startValue, endValue, started, change, percent: base > 0 ? (change / base) * 100 : null });
    });
    return histories;
  }

  // What everything in net worth was worth through a period, as one portfolio of
  // buildPortfolioHistory(): { points, startValue, endValue, started, change, percent }; null without an open
  // account. Accounts closed since count until the day they were closed.
  function buildNetWorthHistory(data, period, rates, today, closesOn = null) {
    const all = { id: 'all' };
    const accounts = (data.accounts || []).map((account) => ({ ...account, portfolioId: all.id }));
    return buildPortfolioHistory({ ...data, portfolios: [all], accounts }, period, rates, today, closesOn).get(all.id) || null;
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

  // What the metal an account holds on `date` cost, at the average price paid, as holdingsOf() counts
  // it: a gift cost nothing. null when it holds none, or when what its opening grams cost is not
  // known (openingCostBasis is null).
  function metalCost(account, transactions, date) {
    let grams = date >= account.openingDate ? account.openingQuantity || 0 : 0;
    if (grams > 0 && account.openingCostBasis == null) return null;
    let cost = grams > 0 ? account.openingCostBasis : 0;
    transactions
      .filter((transaction) => isTrade(transaction) && transaction.date <= date)
      .sort(compareTransactions)
      .forEach((transaction) => {
        const quantity = Math.abs(transaction.quantity || 0);
        if (transaction.type === 'buy') {
          grams += quantity;
          cost += Math.abs(transaction.amount || 0);
        } else if (grams > 0) {
          cost -= cost * Math.min(1, quantity / grams);
          grams = Math.max(0, grams - quantity);
        }
      });
    return grams > 1e-9 ? cost : null;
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
  // its custodian, its share of the portfolio, the shares it holds, what they are worth when the
  // account follows them (automaticValues), with the fees paid on them, and, for metal, its grams and what they cost)
  // and its split by account type and by currency. `total` is what the portfolios are worth
  // together, which is net worth.
  function buildPortfolios(data, rates, today) {
    const dashboard = buildDashboard(data, rates, today);
    const valuer = createValuer(data, rates);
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
        const holdings = isMetalAccount(account) || isAssetAccount(account) ? [] : holdingsOf(transactions, today);
        return {
          ...summary,
          custodianName: custodianNames.get(account.custodianId) || null,
          metalType: account.metalType || null,
          grams: isMetalAccount(account) ? metalGrams(account, transactions, today) : null,
          metalCost: isMetalAccount(account) ? metalCost(account, transactions, today) : null,
          holdings: isShareAccount(account)
            ? holdings.map((holding) => {
                const price = valuer.sharePrice(account, holding.symbol, today);
                return { ...holding, price, value: holding.shares * price, gain: holding.shares * price - holding.cost };
              })
            : holdings,
          fees: isShareAccount(account) ? sumOf(transactions.filter((transaction) => isTrade(transaction) && transaction.date <= today).map((transaction) => transaction.fee || 0)) : 0,
          automaticValues: isMarketAccount(account),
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
      missingSharePrices: dashboard.missingSharePrices,
    };
  }

  // The accounts closed by `today`, the last closed first: { id, name, portfolioName, currency,
  // closedOn, value (what each was worth the day before) }. They keep their history and can be
  // opened again.
  function buildClosedAccounts(data, rates, today) {
    const valuer = createValuer(data, rates);
    const portfolioNames = new Map((data.portfolios || []).map((portfolio) => [portfolio.id, portfolio.name]));
    return (data.accounts || [])
      .filter((account) => !isActive(account, today))
      .map((account) => ({
        id: account.id,
        name: account.name,
        portfolioName: portfolioNames.get(account.portfolioId) || '',
        currency: account.currency,
        closedOn: account.disabledOn,
        value: valuer.accountValue(account, dayBefore(account.disabledOn)),
      }))
      .sort((first, second) => second.closedOn.localeCompare(first.closedOn) || first.name.localeCompare(second.name));
  }

  // ==================== Incomes and expenses of a year ====================

  // An income counts in its month ('YYYY-MM'); its date, when it has one, falls in that month.
  // A planned expense belongs to a year: a monthly one costs its amount every month of it, a
  // yearly one its amount once (in its payment month, or spread when it has none), a one-off
  // ('once') one its amount in its payment month.
  // Amounts in another currency are converted to the main currency at today's rates.

  const MONTHS_IN_YEAR = 12;

  // 'YYYY-01' to 'YYYY-12'.
  function monthsOfYear(year) {
    return Array.from({ length: MONTHS_IN_YEAR }, (_, index) => year + '-' + String(index + 1).padStart(2, '0'));
  }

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
  //   - byMonth: the total of each of its 12 months, January first
  //   - change: against the year before, or null when either year has no income. For the
  //     year in progress only its months up to today's count, in both years, so the two compare.
  //   - previousYearMonths: how many months of each year the change compares (12, or fewer
  //     for the year in progress)
  function buildIncomeYear(data, year, rates, today) {
    const mainCurrency = data.user.mainCurrency;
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
      byMonth: monthsOfYear(year).map((month) => (months.find((entry) => entry.month === month) || { total: 0 }).total),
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
  //   - byMonth: what is planned for each of its 12 months, January first
  //   - change: against the plan of the year before, or null when either year has none
  function buildExpenseYear(data, year, rates) {
    const mainCurrency = data.user.mainCurrency;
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
      byMonth: monthsOfYear(year).map((month) => plannedExpenses(allExpenses, month, (amount, currency) => valuer.convert(amount, currency, mainCurrency))),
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

  // The first day the user has anything on: an account's opening date, a transaction, the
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
    const mainCurrency = data.user.mainCurrency;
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
    // Past days need rates of their own only when something is in another currency or is priced by
    // the market.
    const needsDayRates =
      accounts.some((account) => account.currency !== mainCurrency || isMarketAccount(account)) || (data.assets || []).some((asset) => asset.currency !== mainCurrency);
    const firstDay = firstDataDay(data);
    const firstWealthDay = firstAccountDay(data);

    const incomeOf = (months) =>
      (data.incomes || []).filter((income) => months.includes(income.month)).reduce((sum, income) => sum + toMain(income.amount, income.currency), 0);
    const expensesOf = (months) => expenseMonths(data, months).reduce((sum, month) => sum + countedExpenses(data.expenses || [], month, toMain), 0);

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
    // their sum; given: the part of it that was gifts), the gain (endValue - startValue - moneyAdded) and percent, the gain on the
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
      let given = 0;
      const addFlow = (day, amount) => {
        if (amount) flowsByDay.set(day, (flowsByDay.get(day) || 0) + amount);
      };
      accountList.forEach((account) => {
        const inMain = (amount, currency = account.currency) => endValuer.convert(amount, currency, mainCurrency);
        if (inRange(account.openingDate)) addFlow(account.openingDate, inMain(endValuer.openingWorth(account)));
        endValuer
          .transactionsOf(account.id)
          .filter((transaction) => inRange(transaction.date))
          .forEach((transaction) => {
            const moved = inMain(endValuer.moneyMoved(account, transaction));
            addFlow(transaction.date, moved);
            given += moved - inMain(endValuer.moneySaved(account, transaction));
          });
        if (!isAssetAccount(account)) return;
        (assetsByAccount.get(account.id) || []).forEach((asset) => {
          if (inRange(asset.purchaseDate)) addFlow(asset.purchaseDate, inMain(endValuer.assetValue(asset, asset.purchaseDate), asset.currency));
          if (inRange(asset.saleDate)) addFlow(asset.saleDate, -inMain(endValuer.assetValue(asset, dayBefore(asset.saleDate)), asset.currency));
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
        given,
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
    //   - Wealth on endDate and its change since the day before startDate, without what the user
    //     already had of what came in since (startedWith()); null when the accounts held nothing by
    //     then.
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
          return sum + toMain(valuerOn(today).moneySaved(account, transaction), account.currency);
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
      const wealthAccounts = accounts.filter((account) => isActive(account, endDate) && account.includeInNetWorth !== false);
      const startedIn = (accountList) => startedWith(accountList, startDate, endDate, valuerOn(endDate), mainCurrency, firstWealthDay);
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
        netWorthChange: previousWealth ? changeAgainst(wealth.netWorth, previousWealth.netWorth + startedIn(wealthAccounts)) : null,
        liquidNetWorthChange: previousWealth ? changeAgainst(wealth.liquidNetWorth, previousWealth.liquidNetWorth + startedIn(wealthAccounts.filter((account) => account.includeInLiquidNetWorth !== false))) : null,
        ratesDays,
        missingDays: ratesDays.filter((day) => !(ratesByDay && ratesByDay.get(day))),
      };
    }

    const convertOn = (day, amount, currency) => valuerOn(day).convert(amount, currency, mainCurrency);

    return { firstDay, needsDayRates, valuerOn, convertOn, incomeOf, expensesOf, wealthOn, investedResult, figures };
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
    return { mainCurrency: data.user.mainCurrency, months, needsDayRates: context.needsDayRates };
  }

  // The yearly card: one slide per calendar year, the oldest first: the last 5, or those since the
  // year of the first cash flow month when fewer (none without one), to the year in progress,
  // which runs to today. Each year: { year, ...the figures of createPerformanceContext(), with the
  // time- and money-weighted returns }; for the year in progress, incomes and expenses count
  // through the month in progress (monthCount: how many months count). cashFlowChange: against
  // the same months of the year before, from the first cash flow month on: { year, firstMonth (1 to
  // 12), monthCount (the last one), income, expenses ({ amount, percent }), surplusRatePoints (null
  // without a rate in either year) }; null when that leaves no month.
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
        const comparedMonths = monthsOf(year - 1).filter((month) => month >= firstMonth);
        if (comparedMonths.length > 0) {
          const cashFlowOf = (months) => {
            const income = context.incomeOf(months);
            const expenses = context.expensesOf(months);
            return { income, expenses, rate: income > 0 ? ((income - expenses) / income) * 100 : null };
          };
          const previous = cashFlowOf(comparedMonths);
          const current = cashFlowOf(comparedMonths.map((month) => year + month.substring(4)));
          cashFlowChange = {
            year: year - 1,
            firstMonth: Number(comparedMonths[0].substring(5, 7)),
            monthCount,
            income: changeAgainst(current.income, previous.income),
            expenses: changeAgainst(current.expenses, previous.expenses),
            surplusRatePoints: current.rate != null && previous.rate != null ? current.rate - previous.rate : null,
          };
        }
        years.push({ year, ...result, monthCount, cashFlowChange });
      }
    }
    return { mainCurrency: data.user.mainCurrency, years, needsDayRates: context.needsDayRates };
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
    const mainCurrency = data.user.mainCurrency;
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
        savedByMonth.set(month, (savedByMonth.get(month) || 0) + toMain(valuer.moneySaved(account, transaction), account.currency));
      });

    const months = [...incomeByMonth.keys()]
      .filter((month) => incomeByMonth.get(month) > 0)
      .sort()
      .map((month) => {
        const income = incomeByMonth.get(month);
        const expenses = countedExpenses(data.expenses || [], month, toMain);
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

  // How far ahead the forecast goes, in the order of its selector: 6 months, 12, or as many as
  // there are past months to tell from.
  const FORECAST_RANGES = ['6m', '12m', 'max'];
  const FORECAST_RANGE_MONTHS = { '6m': 6, '12m': 12 };
  // How far back "since the start" goes at most.
  const FORECAST_PAST_MONTHS = 60;
  // The latest months with income that show which sources pay regularly, and how much.
  const REGULAR_INCOME_MONTHS = 3;
  // A month this much above the months beside it holds a bonus (or a 13th salary).
  const BONUS_ABOVE = 0.1;
  // A month that moved more than this many usual surpluses is a one-off (a home bought).
  const ONE_OFF_SURPLUSES = 3;
  // Fewer months than this say nothing about how much of the surplus is saved.
  const SAVING_MONTHS_NEEDED = 3;
  // A forecast needs as many months behind it: with fewer, one good month would go on for a year.
  const FORECAST_MONTHS_NEEDED = 3;
  // Records over fewer months than this show no trend of a pension or a mortgage.
  const TREND_MONTHS_NEEDED = 3;
  // What the forecast can be of, in the order of its selector.
  const FORECAST_SCOPES = ['liquid', 'netWorth'];

  const sumOf = (values) => values.reduce((sum, value) => sum + value, 0);

  function averageAndSpread(values) {
    if (values.length === 0) return { average: 0, spread: 0 };
    const average = sumOf(values) / values.length;
    return { average, spread: Math.sqrt(sumOf(values.map((value) => (value - average) * (value - average))) / values.length) };
  }

  // The middle value; of an even number, the lower of the two in the middle.
  function lowerMedian(values) {
    return [...values].sort((first, second) => first - second)[Math.floor((values.length - 1) / 2)];
  }

  // What income to expect in a month after currentMonth, if the salary stays the same: a function
  // of the month ('YYYY-MM'), or null without any income in the last 3 months.
  //   - A source that paid in 2 of the 3 latest months with income (in every one, when there are
  //     fewer) is regular: it goes on with the median of what it paid in them.
  //   - A bonus of a regular source comes again in its month, every year: what a month of the last 12 paid
  //     above the months beside it, when that is more than 10% of the usual amount.
  //   - Other sources are taken as one-offs; without any regular source, the average income of
  //     the last 12 months is expected instead.
  //   - Income already entered for the month replaces what is expected from its source.
  function expectedIncome(incomes, currentMonth, toMain) {
    const bySource = new Map();
    const totalByMonth = new Map();
    incomes
      .filter((income) => income.month)
      .forEach((income) => {
        const source = (income.source || '').trim().toLowerCase();
        const amount = toMain(income.amount, income.currency);
        if (!bySource.has(source)) bySource.set(source, new Map());
        const months = bySource.get(source);
        months.set(income.month, (months.get(income.month) || 0) + amount);
        totalByMonth.set(income.month, (totalByMonth.get(income.month) || 0) + amount);
      });
    const pastMonths = [...totalByMonth.keys()].filter((month) => month <= currentMonth && totalByMonth.get(month) > 0).sort();
    const latest = pastMonths[pastMonths.length - 1];
    if (!latest || latest < addMonths(currentMonth, -REGULAR_INCOME_MONTHS)) return null;

    const latestMonths = pastMonths.slice(-REGULAR_INCOME_MONTHS);
    const usualBySource = new Map();
    bySource.forEach((months, source) => {
      const amounts = latestMonths.filter((month) => months.get(month) > 0).map((month) => months.get(month));
      if (amounts.length >= Math.min(2, latestMonths.length)) usualBySource.set(source, lowerMedian(amounts));
    });
    const firstCounted = [pastMonths[0], addMonths(latest, 1 - MONTHS_IN_YEAR)].sort()[1];
    const countedMonths = monthsBetween(firstCounted, latest);
    const averageIncome = sumOf(countedMonths.map((month) => totalByMonth.get(month) || 0)) / countedMonths.length;

    function bonusOf(source, month) {
      const months = bySource.get(source);
      let yearBefore = addMonths(month, -MONTHS_IN_YEAR);
      while (yearBefore > currentMonth) yearBefore = addMonths(yearBefore, -MONTHS_IN_YEAR);
      const beside = [addMonths(yearBefore, -1), addMonths(yearBefore, 1)].filter((neighbor) => neighbor <= currentMonth && months.get(neighbor) > 0);
      if (beside.length === 0) return 0;
      const above = (months.get(yearBefore) || 0) - Math.max(...beside.map((neighbor) => months.get(neighbor)));
      return above > usualBySource.get(source) * BONUS_ABOVE ? above : 0;
    }

    return (month) => {
      const entered = totalByMonth.get(month) || 0;
      if (usualBySource.size === 0) return entered || averageIncome;
      const expected = [...usualBySource.keys()].filter((source) => !bySource.get(source).has(month));
      return entered + sumOf(expected.map((source) => usualBySource.get(source) + bonusOf(source, month)));
    };
  }

  // The expenses to expect in a month, and the year whose plan says so (planFor()): null without one.
  function expectedExpenses(expenses, month, toMain) {
    const { planYear } = planFor(expenses, Number(month.substring(0, 4)));
    return planYear ? { planYear, amount: countedExpenses(expenses, month, toMain) } : null;
  }

  // Accounts whose value moves by itself, without a return to compound: a pension that does not
  // track its performance, and value-only accounts (others pay into them).
  function isTrendAccount(account) {
    return !isAssetAccount(account) && !isPerformanceAccount(account) && (Boolean(account.valueOnly) || account.type === 'Retirement Fund');
  }

  // What such an account gains in an average month, in its own currency: the change between its
  // first and its last recorded value of the last 5 years, without the user's own money moved in
  // or out (that is saving); contributions to a value-only account count, as others pay them.
  // 0 when it is empty today or its records cover less than 3 months, and for one priced by the
  // market, which has no such trend.
  function trendPerMonth(account, valuer, today) {
    if (isMarketAccount(account)) return 0;
    const transactions = valuer.transactionsOf(account.id);
    const valueOn = (date) => recordedBalance(account, transactions, date);
    const earliest = addMonths(today.substring(0, 7), -FORECAST_PAST_MONTHS) + '-01';
    const days = [account.openingDate, ...transactions.map((transaction) => transaction.date)].filter((day) => day && day >= earliest && day <= today).sort();
    const firstDay = days.find((day) => valueOn(day) > 0);
    const lastDay = days[days.length - 1];
    if (!firstDay || valueOn(today) <= 0) return 0;
    const months = yearsBetween(firstDay, lastDay) * MONTHS_IN_YEAR;
    if (months < TREND_MONTHS_NEEDED) return 0;
    const moved = account.valueOnly
      ? 0
      : sumOf(transactions.filter((transaction) => transaction.date > firstDay && transaction.date <= lastDay).map((transaction) => valuer.moneyMoved(account, transaction)));
    return (valueOn(lastDay) - valueOn(firstDay) - moved) / months;
  }

  // What an asset owned today will be worth on a later `date`, in its own currency: its value goes
  // on changing by its yearly percent, and what is owed of its loans as loanOwed(). A mortgage from
  // before the loans goes down as it did on average between the purchase and the latest amount
  // entered (3 months later at least), else it stays as it is.
  function projectedAssetValue(asset, history, loans, today, date) {
    const known = history.filter((entry) => entry.date <= today);
    if (loans.length > 0) return assetOwnedValue({ ...asset, saleDate: null }, known, date, loans);
    const latest = latestHistory(known, 'mortgage', today);
    const months = latest ? yearsBetween(asset.purchaseDate, latest.date) * MONTHS_IN_YEAR : 0;
    if (months >= TREND_MONTHS_NEEDED) {
      const paidPerMonth = Math.max(0, ((asset.mortgageAtPurchase || 0) - latest.amount) / months);
      const owed = Math.max(0, latest.amount - paidPerMonth * yearsBetween(today, date) * MONTHS_IN_YEAR);
      known.push({ id: Infinity, kind: 'mortgage', date, amount: owed });
    }
    return assetOwnedValue({ ...asset, saleDate: null }, known, date);
  }

  // Liquid net worth, or net worth, over the next months: what the investments are likely to
  // gain, from how they did since the start, plus what is likely to be saved of the expected surplus,
  // plus how property and pensions change by themselves.
  // scope: 'liquid' counts the accounts in net worth and in liquid net worth, 'netWorth' all those in
  // net worth. "Since the start" is every whole month since the first account, 60 at most.
  // range: one of FORECAST_RANGES. 'max' goes as many months ahead as there are whole months since
  // both the returns and the surplus are known (maxMonths; the returns alone without a surplus,
  // or the surplus alone without returns). With 12 or fewer it is the same as '12m'.
  //   - range, monthCount: the range used and how many months it goes ahead.
  //   - Return: what the accounts that track their performance (isPerformanceAccount()) gained
  //     each month, on the money at work in it (their start value plus the money put in). Months
  //     with no money at work are left out; without any whole month, the month in progress stands
  //     in. meanReturn is their compound average, spread how much a month differs from it (standard
  //     deviation). Cash is taken to stay as it is; new money is split between it and the investments
  //     as today (investedShare).
  //   - Property: the assets owned today, each as projectedAssetValue(). Pensions: trendPerMonth().
  //   - Surplus of each month to come: expectedIncome() minus expectedExpenses(). hasSurplus is
  //     false when either is unknown: the forecast is then of the investments alone.
  //   - savedShare: the part of the surplus that stayed in the accounts counted since both incomes and
  //     expenses are registered, from 0 to 1: how much more cash there was, plus the money put in
  //     investments, pensions and property (their gains and opening values are no saving), over
  //     the surplus. The rest was spent beyond the plan or, for 'liquid', moved to accounts that
  //     are not liquid. Months with a one-off (see ONE_OFF_SURPLUSES) are left
  //     out (oneOffMonths). 1 with fewer than 3 months to tell, or when a deficit is expected.
  //   - projections: [{ month, income, expenses, surplus, saved, pessimistic, neutral, optimistic }].
  //     NEUTRAL uses the averages. PESSIMISTIC and OPTIMISTIC are one standard deviation away, of
  //     both the returns and the money saved; as good and bad months partly cancel out, that
  //     distance grows with the square root of the number of months.
  //   - totals over those months: income, expenses, surplus, saved (of the surplus), gain (of the
  //     investments), property and pensions: currentValue + the last four = projectedValue, the
  //     neutral one. hasProperty, hasPensions: whether any of the accounts counted is one.
  //   - assumedPlanYear: the year whose expenses stand in for the years without a plan
  //     (yearsWithoutPlan), or null.
  //   - history: what the accounts counted were worth at the end of each month before this one, one
  //     fewer than monthCount (from the user's first data on), and today.
  //   - hasForecast: false without any value today, with nothing to project it from, or too early:
  //     less than 3 months after that of the first account. forecastFrom is then the month
  //     ('YYYY-MM') it starts in, else null.
  //   - ratesDays / missingDays: the past days valued with their own rates (the month ends), and
  //     those not loaded yet or that could not be, see createPerformanceContext().
  function buildForecast(data, rates, ratesByDay, today, scope = 'liquid', range = '12m') {
    const mainCurrency = data.user.mainCurrency;
    const isCounted = (account) => account.includeInNetWorth !== false && (scope === 'netWorth' || account.includeInLiquidNetWorth !== false);
    // Only the accounts counted: the others need no value, nor rates of past days.
    const accounts = (data.accounts || []).filter(isCounted);
    const accountIds = new Set(accounts.map((account) => account.id));
    const countedData = {
      ...data,
      accounts,
      transactions: (data.transactions || []).filter((transaction) => accountIds.has(transaction.accountId)),
      assets: (data.assets || []).filter((asset) => accountIds.has(asset.accountId)),
    };
    const context = createPerformanceContext(countedData, rates, ratesByDay, today);
    const valuer = createValuer(countedData, rates);
    const toMain = (amount, currency) => valuer.convert(amount, currency, mainCurrency);
    const currentMonth = today.substring(0, 7);
    const firstDay = firstAccountDay(countedData);
    const usedDays = new Set();
    const useDay = (day) => {
      if (day !== today) usedDays.add(day);
    };
    const valueOn = (date) => {
      useDay(date);
      return context.wealthOn(date).netWorth;
    };

    const currentValue = valueOn(today);

    // ----- Since the start: the returns, and the money that stayed besides them -----

    // The return of the investments over some days, in percent; null with no money at work.
    function returnIn(startDate, endDate) {
      const accountList = accounts.filter((account) => isActive(account, endDate) && isPerformanceAccount(account));
      if (accountList.length === 0) return null;
      const result = context.investedResult(accountList, startDate, endDate);
      useDay(result.startDay);
      useDay(endDate);
      // Money taken out worked until then: it is not deducted, or emptying an account would
      // leave next to nothing to count its gain on.
      const atWork = result.startValue + sumOf(result.flows.map((flow) => Math.max(0, flow.amount)));
      return atWork > 0 ? (result.gain / atWork) * 100 : null;
    }

    // The part of the surplus that stayed in the accounts counted (see savedShare above).
    const isCash = (account) => !isPerformanceAccount(account) && !isAssetAccount(account) && !isTrendAccount(account);
    const cashAccounts = accounts.filter(isCash);
    const savingAccounts = accounts.filter((account) => !isCash(account) && !account.valueOnly);
    function keptIn(startDate, endDate) {
      const openedIn = (accountList) =>
        sumOf(
          accountList
            .filter((account) => account.openingDate >= startDate && account.openingDate <= endDate)
            .map((account) => context.convertOn(endDate, context.valuerOn(endDate).openingWorth(account), account.currency)),
        );
      const cash = context.investedResult(cashAccounts, startDate, endDate);
      const invested = context.investedResult(savingAccounts, startDate, endDate);
      const moved = invested.moneyAdded - invested.given;
      useDay(cash.startDay);
      useDay(endDate);
      return cash.endValue - cash.startValue - openedIn(cashAccounts) + moved - openedIn(savingAccounts);
    }

    const earliest = addMonths(currentMonth, -FORECAST_PAST_MONTHS);
    const firstMonth = firstDay && firstDay.substring(0, 7) > earliest ? firstDay.substring(0, 7) : earliest;
    const firstCashFlow = firstCashFlowMonth(data);
    const isTooEarly = Boolean(firstDay) && addMonths(firstMonth, FORECAST_MONTHS_NEEDED) > currentMonth;
    let returns = [];
    const savingMonths = [];
    for (let month = firstMonth; firstDay && month < currentMonth; month = addMonths(month, 1)) {
      const startDate = month + '-01';
      const endDate = lastDayOfMonth(month);
      const percent = returnIn(startDate, endDate);
      if (percent != null) returns.push({ month, percent });
      if (!firstCashFlow || month < firstCashFlow) continue;
      const income = sumOf((data.incomes || []).filter((item) => item.month === month).map((item) => toMain(item.amount, item.currency)));
      if (income <= 0) continue;
      savingMonths.push({ month, surplus: income - countedExpenses(data.expenses || [], month, toMain), kept: keptIn(startDate, endDate) });
    }
    const firstKnownMonth = [returns, savingMonths]
      .filter((months) => months.length > 0)
      .map((months) => months[0].month)
      .reduce((latest, month) => (month > latest ? month : latest), '');
    const maxMonths = firstKnownMonth ? monthsBetween(firstKnownMonth, currentMonth).length - 1 : 0;
    const usedRange = range === 'max' && maxMonths <= FORECAST_RANGE_MONTHS['12m'] ? '12m' : range;
    const monthCount = FORECAST_RANGE_MONTHS[usedRange] || maxMonths;
    if (returns.length === 0 && firstDay && firstDay <= today) {
      const percent = returnIn(currentMonth + '-01', today);
      if (percent != null) returns = [{ month: currentMonth, percent }];
    }

    const history = [];
    for (let offset = 1 - monthCount; offset < 0; offset++) {
      const month = addMonths(currentMonth, offset);
      const date = lastDayOfMonth(month);
      if (firstDay && firstDay <= date) history.push({ month, date, value: valueOn(date) });
    }
    history.push({ month: currentMonth, date: today, value: currentValue });

    const usualSurplus = savingMonths.length ? Math.abs(lowerMedian(savingMonths.map((item) => item.surplus))) : 0;
    const isOneOff = (item) => Math.abs(item.kept) > usualSurplus * ONE_OFF_SURPLUSES;
    const oneOffMonths = savingMonths.filter(isOneOff).map((item) => item.month);
    const countedMonths = savingMonths.filter((item) => !isOneOff(item));
    const pastSurplus = sumOf(countedMonths.map((item) => item.surplus));
    const knowsSaving = countedMonths.length >= SAVING_MONTHS_NEEDED && pastSurplus > 0;
    const pastShare = knowsSaving ? Math.min(1, Math.max(0, sumOf(countedMonths.map((item) => item.kept)) / pastSurplus)) : 1;
    const savingSpread = knowsSaving ? averageAndSpread(countedMonths.map((item) => item.kept - item.surplus * pastShare)).spread : 0;

    // ----- The surplus of the months to come -----

    const incomeOf = expectedIncome(data.incomes || [], currentMonth, toMain);
    const monthsToCome = Array.from({ length: monthCount }, (unused, index) => addMonths(currentMonth, index + 1));
    const expensesToCome = monthsToCome.map((month) => expectedExpenses(data.expenses || [], month, toMain));
    const hasSurplus = Boolean(incomeOf) && expensesToCome.every(Boolean);
    const cashFlow = monthsToCome.map((month, index) => {
      const income = hasSurplus ? incomeOf(month) : 0;
      const expenses = hasSurplus ? expensesToCome[index].amount : 0;
      return { month, income, expenses, surplus: income - expenses };
    });
    const totalOf = (key) => sumOf(cashFlow.map((item) => item[key]));
    const savedShare = totalOf('surplus') > 0 ? pastShare : 1;
    const yearOf = (month) => Number(month.substring(0, 4));
    const withoutPlan = hasSurplus ? monthsToCome.map((month, index) => ({ year: yearOf(month), planYear: expensesToCome[index].planYear })).filter((item) => item.year !== item.planYear) : [];

    // ----- Property and pensions -----

    const openAccounts = accounts.filter((account) => isActive(account, today));
    const openIds = new Set(openAccounts.map((account) => account.id));
    const ownedAssets = countedData.assets.filter((asset) => openIds.has(asset.accountId) && asset.purchaseDate <= today && !(asset.saleDate && asset.saleDate <= today));
    const historyByAsset = groupBy(data.assetHistory || [], 'assetId');
    const loansByAsset = groupBy(data.loans || [], 'assetId');
    const propertyOn = (date) =>
      sumOf(ownedAssets.map((asset) => toMain(projectedAssetValue(asset, historyByAsset.get(asset.id) || [], loansByAsset.get(asset.id) || [], today, date), asset.currency)));
    const propertyToday = propertyOn(today);
    const trendAccounts = openAccounts.filter(isTrendAccount);
    const pensionsPerMonth = sumOf(trendAccounts.map((account) => toMain(trendPerMonth(account, valuer, today), account.currency)));

    const ratesDays = context.needsDayRates ? [...usedDays].sort() : [];
    const result = {
      mainCurrency,
      range: usedRange,
      monthCount,
      maxMonths,
      forecastFrom: isTooEarly ? addMonths(firstMonth, FORECAST_MONTHS_NEEDED) : null,
      hasForecast: !isTooEarly && currentValue > 0 && (returns.length > 0 || hasSurplus || ownedAssets.length > 0 || trendAccounts.length > 0),
      hasSurplus,
      hasProperty: ownedAssets.length > 0,
      hasPensions: trendAccounts.length > 0,
      history,
      currentValue,
      returns,
      ratesDays,
      missingDays: ratesDays.filter((day) => !(ratesByDay && ratesByDay.get(day))),
    };
    if (!result.hasForecast) return result;

    // ----- Projections -----

    // On logarithms, so that the average compounds to what the investments really did. A month
    // that lost everything counts as -99%.
    const { average, spread } = averageAndSpread(returns.map((item) => Math.log(Math.max(0.01, 1 + item.percent / 100))));
    const valueToday = (accountList) => sumOf(accountList.map((account) => toMain(valuer.accountValue(account, today), account.currency)));
    const investedToday = valueToday(openAccounts.filter(isPerformanceAccount));
    const moneyToday = investedToday + valueToday(openAccounts.filter(isCash));
    const investedShare = moneyToday > 0 ? Math.max(0, investedToday / moneyToday) : 0;
    // How much property and pensions will have changed after each month.
    const propertyChanges = monthsToCome.map((month) => propertyOn(lastDayOfMonth(month)) - propertyToday);
    const pensionChanges = monthsToCome.map((unused, index) => pensionsPerMonth * (index + 1));

    // direction: 0 for the averages, -1 or 1 for one standard deviation below or above.
    function project(direction) {
      let money = moneyToday;
      return cashFlow.map((item, index) => {
        const deviation = direction * (Math.sqrt(index + 1) - Math.sqrt(index));
        const growth = Math.exp(average + spread * deviation) - 1;
        const saved = item.surplus * savedShare + (hasSurplus ? savingSpread * deviation : 0);
        money = money * Math.max(0, 1 + investedShare * growth) + saved;
        return currentValue + (money - moneyToday) + propertyChanges[index] + pensionChanges[index];
      });
    }
    const [pessimistic, neutral, optimistic] = [-1, 0, 1].map(project);
    const projections = cashFlow.map((item, index) => ({
      ...item,
      saved: item.surplus * savedShare,
      pessimistic: pessimistic[index],
      neutral: neutral[index],
      optimistic: optimistic[index],
    }));
    const projectedValue = neutral[monthCount - 1];
    const growth = projectedValue - currentValue;
    const saved = totalOf('surplus') * savedShare;
    const property = propertyChanges[monthCount - 1];
    const pensions = pensionChanges[monthCount - 1];
    return {
      ...result,
      meanReturn: (Math.exp(average) - 1) * 100,
      spread: spread * 100,
      investedShare,
      savedShare,
      savingMonths: countedMonths.length,
      knowsSaving,
      oneOffMonths,
      assumedPlanYear: withoutPlan.length ? withoutPlan[0].planYear : null,
      yearsWithoutPlan: [...new Set(withoutPlan.map((item) => item.year))],
      projections,
      totals: { income: totalOf('income'), expenses: totalOf('expenses'), surplus: totalOf('surplus'), saved, gain: growth - saved - property - pensions, property, pensions },
      projectedValue,
      growth: { amount: growth, percent: (growth / currentValue) * 100 },
    };
  }

  // ==================== Goals ====================

  // data: { user, accounts, transactions, assets, assetHistory, loans, goals } as the API sends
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
    const mainCurrency = data.user.mainCurrency;
    const valuer = createValuer(data, rates);
    const accountsById = new Map((data.accounts || []).map((account) => [account.id, account]));
    const values = new Map();
    (data.accounts || []).forEach((account) => {
      values.set(account.id, isActive(account, today) ? valuer.convert(valuer.accountValue(account, today), account.currency, mainCurrency) : 0);
    });
    const goals = fundGoals(data.goals || [], values).map((goal) => ({
      ...goal,
      allocations: goal.allocations.map((allocation) => {
        const account = accountsById.get(allocation.accountId) || null;
        return {
          ...allocation,
          accountName: account ? account.name : MaxLanguage.translate('Account #{number}', { number: allocation.accountId }),
          closed: Boolean(account && !isActive(account, today)),
        };
      }),
    }));

    const allocatedIds = new Set((data.goals || []).flatMap((goal) => (goal.allocations || []).map((allocation) => allocation.accountId)));
    const foreignAssetAccountIds = new Set(
      (data.assets || []).filter((asset) => asset.currency !== (accountsById.get(asset.accountId) || {}).currency).map((asset) => asset.accountId),
    );
    const needsRates = (data.accounts || []).some(
      (account) => allocatedIds.has(account.id) && (account.currency !== mainCurrency || isMarketAccount(account) || foreignAssetAccountIds.has(account.id)),
    );

    return {
      mainCurrency,
      goals,
      totalTarget: sumOf(goals.map((goal) => goal.target)),
      totalFunded: sumOf(goals.map((goal) => goal.funded)),
      reachedCount: goals.filter((goal) => goal.reached).length,
      needsRates,
      missingRates: valuer.missingRates(),
      missingMetalPrice: valuer.missingMetalPrice(),
      missingSharePrices: valuer.missingSharePrices(),
    };
  }

  // The goals in the order they are funded, each with what it takes from accounts worth `values`
  // (a Map of account id to its value in the main currency; less than nothing counts as nothing).
  function fundGoals(savingsGoals, values) {
    const remaining = new Map([...values].map(([accountId, value]) => [accountId, Math.max(0, value)]));
    const orderOf = (goal) => (goal.priority == null ? Infinity : goal.priority);
    const ordered = [...savingsGoals].sort((first, second) => orderOf(first) - orderOf(second) || first.id - second.id);

    return ordered.map((goal, index) => {
      const target = goal.target || 0;
      let funded = 0;
      let available = 0;
      const allocations = (goal.allocations || []).map((allocation) => {
        const accountValue = remaining.get(allocation.accountId) || 0;
        const share = accountValue * ((allocation.sharePercent || 0) / 100);
        available += share;
        const taken = Math.max(0, Math.min(share, target - funded));
        funded += taken;
        remaining.set(allocation.accountId, accountValue - taken);
        return {
          accountId: allocation.accountId,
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
  }

  // The usual monthly change of an account counts its last 2 years, or since it holds anything.
  const PACE_MONTHS = 24;
  // Fewer whole months than this say nothing about it.
  const PACE_MONTHS_NEEDED = 3;
  // A month that changed more than this many times the usual change is a one-off (a car bought,
  // a transfer between accounts).
  const PACE_ONE_OFF = 5;
  // A goal further away than this is not predicted.
  const GOAL_MONTHS_AHEAD = 360;

  // What an account's value usually changes in a month, from its values at the end of each month
  // (the oldest first), whatever changed it: money put in or taken out, gains, losses. Months that
  // changed far more than the others are left out. 0 when it changed in one month only, which
  // shows no pace; null with too few months to tell.
  function usualChange(monthValues) {
    const changes = monthValues.slice(1).map((value, index) => value - monthValues[index]);
    if (changes.length < PACE_MONTHS_NEEDED) return null;
    const sizes = changes.map(Math.abs).filter((size) => size >= 0.01);
    if (sizes.length < 2) return 0;
    const largest = lowerMedian(sizes) * PACE_ONE_OFF;
    const usual = changes.filter((change) => Math.abs(change) <= largest);
    return sumOf(usual) / usual.length;
  }

  // When each savings goal is likely to be reached, if the accounts that fund the goals go on as
  // they did: each account's value moves by its usual change (usualChange()) every month from
  // today on, never below zero, and the goals are funded from those values as buildGoals() does
  // today. Each account counts in its own currency, at today's exchange rate; metals and shares
  // at the price of each month's end.
  //   - goals: those of buildGoals(), each with `outlook`: 'reached', 'predicted' (reachedMonth
  //     'YYYY-MM' and monthsAhead say when), 'tooFar' (nearer every month, but not within 30
  //     years), 'notAtThisPace' (it comes no nearer) or 'tooEarly' (none of its accounts has
  //     the history to tell; an account without history counts as staying as it is).
  //   - changePerMonth: what all the accounts that fund a goal usually change together, in the
  //     main currency; monthsKnown: the most months of history it comes from.
  //   - ratesDays / missingDays: the past days it values with their own prices, and those not
  //     loaded yet or that could not be (as buildForecast()).
  function buildGoalForecast(data, rates, ratesByDay, today) {
    const result = buildGoals(data, rates, today);
    const context = createPerformanceContext(data, rates, ratesByDay, today);
    const valuer = context.valuerOn(today);
    const currentMonth = today.substring(0, 7);
    const monthEnds = Array.from({ length: PACE_MONTHS + 1 }, (unused, index) => lastDayOfMonth(addMonths(currentMonth, index - PACE_MONTHS - 1)));

    const fundingIds = new Set(result.goals.flatMap((goal) => goal.allocations.map((allocation) => allocation.accountId)));
    const fundingAccounts = (data.accounts || []).filter((account) => fundingIds.has(account.id) && isActive(account, today));
    const usedDays = new Set();
    let monthsKnown = 0;
    const paces = new Map();
    const valuesToday = new Map();
    fundingAccounts.forEach((account) => {
      const toMain = (amount) => valuer.convert(amount, account.currency, result.mainCurrency);
      const ownValues = monthEnds.map((day) => context.valuerOn(day).accountValue(account, day));
      const firstIndex = ownValues.findIndex((value) => value > 0);
      const knownValues = firstIndex < 0 ? [] : ownValues.slice(firstIndex);
      if (isMarketAccount(account)) monthEnds.slice(monthEnds.length - knownValues.length).forEach((day) => usedDays.add(day));
      const pace = usualChange(knownValues);
      if (pace != null) {
        paces.set(account.id, toMain(pace));
        monthsKnown = Math.max(monthsKnown, knownValues.length - 1);
      }
      valuesToday.set(account.id, toMain(valuer.accountValue(account, today)));
    });

    const valuesAfter = (months) => new Map([...valuesToday].map(([accountId, value]) => [accountId, value + (paces.get(accountId) || 0) * months]));
    const reachedAfter = new Map();
    const waitingIds = new Set(result.goals.filter((goal) => !goal.reached).map((goal) => goal.id));
    let lastFunding = null;
    for (let months = 1; paces.size > 0 && waitingIds.size > 0 && months <= GOAL_MONTHS_AHEAD; months++) {
      lastFunding = fundGoals(data.goals || [], valuesAfter(months));
      lastFunding
        .filter((goal) => goal.reached && waitingIds.has(goal.id))
        .forEach((goal) => {
          reachedAfter.set(goal.id, months);
          waitingIds.delete(goal.id);
        });
    }

    function outlookOf(goal) {
      if (goal.reached) return { outlook: 'reached' };
      if (!goal.allocations.some((allocation) => paces.has(allocation.accountId))) return { outlook: 'tooEarly' };
      if (reachedAfter.has(goal.id)) {
        const monthsAhead = reachedAfter.get(goal.id);
        return { outlook: 'predicted', monthsAhead, reachedMonth: addMonths(currentMonth, monthsAhead) };
      }
      const lastAvailable = lastFunding.find((item) => item.id === goal.id).available;
      return { outlook: lastAvailable > goal.available ? 'tooFar' : 'notAtThisPace' };
    }

    const ratesDays = [...usedDays].sort();
    return {
      ...result,
      goals: result.goals.map((goal) => ({ ...goal, ...outlookOf(goal) })),
      changePerMonth: sumOf([...paces.values()]),
      monthsKnown,
      ratesDays,
      missingDays: ratesDays.filter((day) => !(ratesByDay && ratesByDay.get(day))),
    };
  }

  return {
    ACCOUNT_TYPES,
    PERIODS,
    LONG_PERIODS,
    HISTORY_POINTS,
    isMarketAccount,
    isGift,
    planFor,
    recordedBalance,
    metalGrams,
    sharesCountFrom,
    owedAfter,
    loanOwed,
    mortgageOwed,
    assetOwnedValue,
    periodStart,
    periodStartDay,
    historyDays,
    buildDashboard,
    buildPeriod,
    buildInvestmentPerformance,
    portfolioGains,
    buildPortfolioHistory,
    buildNetWorthHistory,
    holdingsOf,
    buildPortfolios,
    buildClosedAccounts,
    yearlyCost,
    buildIncomeYear,
    buildExpenseYear,
    buildMonthlyPerformance,
    buildYearlyPerformance,
    TREND_RANGES,
    buildSurplusTrend,
    trendRange,
    trendStatistics,
    FORECAST_SCOPES,
    FORECAST_RANGES,
    buildForecast,
    buildGoals,
    buildGoalForecast,
  };
})();
