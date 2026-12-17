/* ===== Max valuation (max/js/valuation.js) =====
 *
 * Turns a profile's facts, as the LibertyFinance API stores them, into what the
 * dashboard shows: what each account is worth today, net worth, liquid net worth,
 * the split by portfolio and by account type, and this month's cash flow. The API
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

  // Price per gram of the latest trade, else the opening value per opening gram; null without either.
  function lastKnownPricePerGram(account, transactions) {
    const trades = transactions.filter((transaction) => (transaction.type === 'buy' || transaction.type === 'sell') && transaction.unitPrice > 0).sort(compareTransactions);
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

  // ==================== Dashboard ====================

  // data: { profile, portfolios, accounts, transactions, assets, assetHistory, incomes, expenses }
  // as the API sends them; rates: MaxMarket.createRates() or null while they load;
  // today: 'YYYY-MM-DD' (the user's day).
  function buildDashboard(data, rates, today) {
    const mainCurrency = data.profile.mainCurrency;
    const missingRates = new Set();
    let missingMetalPrice = false;

    // Converts an amount; without a rate it counts 1:1, and once the rates are there the
    // currency that has none is remembered.
    function convert(amount, fromCurrency, toCurrency) {
      if (fromCurrency === toCurrency) return amount;
      const factor = rates ? rates.rate(fromCurrency, toCurrency) : null;
      if (factor != null) return amount * factor;
      if (rates) [fromCurrency, toCurrency].filter((currency) => !rates.knows(currency)).forEach((currency) => missingRates.add(currency));
      return amount;
    }

    const transactionsByAccount = groupBy(data.transactions || [], 'accountId');
    const assetsByAccount = groupBy(data.assets || [], 'accountId');
    const historyByAsset = groupBy(data.assetHistory || [], 'assetId');

    function accountValue(account) {
      const transactions = transactionsByAccount.get(account.id) || [];
      if (isAssetAccount(account)) {
        return (assetsByAccount.get(account.id) || []).reduce(
          (sum, asset) => sum + convert(assetOwnedValue(asset, historyByAsset.get(asset.id) || [], today), asset.currency, account.currency),
          0,
        );
      }
      if (isMetalAccount(account)) {
        const grams = metalGrams(account, transactions, today);
        const marketPrice = rates ? rates.metalPerGram(account.metalType, account.currency) : null;
        if (marketPrice != null) return grams * marketPrice;
        if (grams > 0) missingMetalPrice = true;
        const knownPrice = lastKnownPricePerGram(account, transactions);
        return knownPrice != null ? grams * knownPrice : recordedBalance(account, transactions, today);
      }
      return recordedBalance(account, transactions, today);
    }

    // ----- Accounts, portfolios, types -----

    const activeAccounts = (data.accounts || []).filter((account) => isActive(account, today));
    const accounts = activeAccounts.map((account) => {
      const value = accountValue(account);
      return {
        id: account.id,
        portfolioId: account.portfolioId,
        name: account.name,
        type: account.type,
        currency: account.currency,
        value,
        valueInMain: convert(value, account.currency, mainCurrency),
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

    // ----- This month -----

    const month = today.substring(0, 7);
    const year = Number(today.substring(0, 4));
    const monthNumber = Number(today.substring(5, 7));

    // Income recorded for this month.
    const income = (data.incomes || [])
      .filter((item) => item.month === month)
      .reduce((sum, item) => sum + convert(item.amount, item.currency, mainCurrency), 0);

    // Planned expenses of this month: monthly ones in full, yearly ones in their payment
    // month, or a twelfth every month when they have none.
    const expenses = (data.expenses || [])
      .filter((item) => item.year === year)
      .reduce((sum, item) => {
        const amount = convert(item.amount, item.currency, mainCurrency);
        if (item.frequency === 'monthly') return sum + amount;
        if (item.paymentMonth) return item.paymentMonth === monthNumber ? sum + amount : sum;
        return sum + amount / 12;
      }, 0);

    // Money that reached the user's accounts this month: deposits and metal buys minus
    // withdrawals and metal sells. Value-only accounts are left out: that money is not the user's.
    const accountsById = new Map((data.accounts || []).map((account) => [account.id, account]));
    const saved = (data.transactions || [])
      .filter((transaction) => transaction.date.startsWith(month) && transaction.date <= today)
      .reduce((sum, transaction) => {
        const account = accountsById.get(transaction.accountId);
        if (!account || account.valueOnly) return sum;
        const amount = Math.abs(transaction.amount || 0);
        let flow = 0;
        if (transaction.type === 'deposit') flow = amount;
        else if (transaction.type === 'withdrawal') flow = -amount;
        else if (isMetalAccount(account) && transaction.type === 'buy') flow = amount;
        else if (isMetalAccount(account) && transaction.type === 'sell') flow = -amount;
        return sum + convert(flow, account.currency, mainCurrency);
      }, 0);

    const surplus = income - expenses;
    const thisMonth = {
      month,
      income,
      expenses,
      surplus,
      surplusRate: income > 0 ? (surplus / income) * 100 : null,
      saved,
      surplusSaved: surplus > 0 ? (saved / surplus) * 100 : null,
      leftToSave: Math.max(0, surplus - saved),
    };

    // ----- Latest transactions -----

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
      (data.incomes || []).some((item) => item.month === month && item.currency !== mainCurrency) ||
      (data.expenses || []).some((item) => item.year === year && item.currency !== mainCurrency);

    return {
      mainCurrency,
      netWorth,
      liquidNetWorth,
      accountCount: accounts.length,
      portfolios,
      accountTypes,
      thisMonth,
      recentTransactions,
      needsRates,
      missingRates: [...missingRates].sort(),
      missingMetalPrice: Boolean(rates) && missingMetalPrice,
    };
  }

  return { ACCOUNT_TYPES, recordedBalance, metalGrams, assetOwnedValue, buildDashboard };
})();
