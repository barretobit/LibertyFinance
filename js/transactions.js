/* ===== Max transactions (js/transactions.js) =====
 *
 * The rules of an account's transactions, for the portfolios page: which types fit an account,
 * what the form's fields make (or what is wrong with them), and how a transaction reads in the
 * list. No page access: plain functions, tested in tests/max-transactions.test.js.
 *
 * As the LibertyFinance API stores them:
 *   - deposit, withdrawal: money put into or taken out of the account. Amount is signed
 *     (a withdrawal is negative).
 *   - valuation: what the whole account is worth that day.
 *   - buy, sell: metal by the gram, or shares with a symbol (as Randata names it). Quantity and
 *     UnitPrice are above 0, the price in the account's currency. Amount includes the fee: a buy
 *     is what it cost in all, a sell what it brought, negative.
 * Metal can also come as a gift, or have a price nobody remembers (ORIGINS). Both are a buy at the
 * market price of their day: a gift with amount 0, as it cost nothing (MaxValuation.isGift()).
 * Trading shares moves money inside the account, so it does not change its value; an account with
 * automatic values (metal, or an investment account that follows its shares) is worth what it
 * holds at the market price instead, so it takes buys and sells only (see js/valuation.js). Real
 * estate and tangible assets are valued from their assets and take none.
 *
 * An investment account that follows its shares (holdsShares()) takes the total paid or received
 * in place of the fee: what it has on top of the shares, or a sale brings less than them, is the
 * fee (tradeFee()). The API works it out the same way (Rules/ShareTrade.cs). What it buys comes from
 * Randata's list, so that its price is known.
 */

const MaxTransactions = (() => {
  const { translate } = MaxLanguage;
  const TYPE_NAMES = { deposit: translate('Deposit'), withdrawal: translate('Withdrawal'), valuation: translate('Valuation'), buy: translate('Buy'), sell: translate('Sell') };
  const MONEY_TYPES = ['deposit', 'withdrawal', 'valuation'];
  const TRADE_TYPES = ['buy', 'sell'];
  // How the user got metal, the first one picked.
  const ORIGINS = { bought: translate('I bought it'), gift: translate('It was a gift'), unknown: translate('I don’t remember the price') };
  const ASSET_ACCOUNT_TYPES = ['Real Estate', 'Tangible Asset'];
  // Amounts are stored with 4 decimals, grams with 6: less than this is no difference.
  const AMOUNT_FACTOR = 10000;
  const SMALLEST_QUANTITY = 0.000001;
  const SMALLEST_COINS = { JPY: 1 };

  function isTrade(type) {
    return TRADE_TYPES.includes(type);
  }

  function isMetalAccount(account) {
    return account.type === 'Precious Metal';
  }

  // Its value comes from the market: none can be typed in.
  function hasAutomaticValues(account) {
    return MaxValuation.isMarketAccount(account);
  }

  // An investment account worth its stocks and funds at their market price.
  function holdsShares(account) {
    return hasAutomaticValues(account) && !isMetalAccount(account);
  }

  function takesTransactions(account) {
    return !ASSET_ACCOUNT_TYPES.includes(account.type);
  }

  // Whether shares can be bought in the account: in one that follows its shares, and in one updated
  // by hand only when it already has trades. There a buy leaves the value as it is, so to someone who
  // starts, what was bought would look worth nothing.
  function takesTrades(account, transactions) {
    if (!takesTransactions(account) || account.type === 'Cash Account') return false;
    return hasAutomaticValues(account) || transactions.some((transaction) => transaction.accountId === account.id && isTrade(transaction.type));
  }

  // The types a new transaction of the account can have, the first one picked. transactions: the
  // user's (see takesTrades()). The type of an `existing` one is offered too (stored by Luc, for
  // example), so changing it keeps its type.
  function typesFor(account, transactions, existing) {
    let types = [...MONEY_TYPES];
    if (!takesTransactions(account)) types = [];
    else if (hasAutomaticValues(account)) types = [...TRADE_TYPES];
    else if (takesTrades(account, transactions)) types.push(...TRADE_TYPES);
    if (existing && !types.includes(existing.type)) types.push(existing.type);
    return types;
  }

  // What a trade costs (buy) or brings (sell, negative), the fee included.
  function tradeAmount(type, quantity, unitPrice, fee) {
    const price = quantity * unitPrice;
    const amount = type === 'buy' ? price + (fee || 0) : (fee || 0) - price;
    return Math.round(amount * AMOUNT_FACTOR) / AMOUNT_FACTOR || 0;
  }

  // The fee of a trade, from the total paid or received; null when the total is less than the shares
  // cost, or more than they brought. A bank rounds the total to the smallest coin, and the price it
  // prints too: up to half a coin a share is a rounding, no fee.
  function tradeFee(type, quantity, unitPrice, total, currency) {
    const smallestCoin = SMALLEST_COINS[currency] || 0.01;
    const difference = Math.round((type === 'buy' ? total - quantity * unitPrice : quantity * unitPrice - total) * AMOUNT_FACTOR) / AMOUNT_FACTOR;
    if (difference < -smallestCoin * (1 + quantity / 2)) return null;
    return difference < smallestCoin ? 0 : difference;
  }

  // The account's transactions, the latest first; on the same day, the last one entered first.
  function latestFirst(transactions, accountId) {
    return transactions
      .filter((transaction) => transaction.accountId === accountId)
      .sort((first, second) => second.date.localeCompare(first.date) || second.id - first.id);
  }

  // How the amount shows in the list: money into the account (direction 1), out of it (-1), or
  // neither (0: a valuation states a value, a share trade moves money inside the account).
  function movement(account, transaction) {
    // A gift comes in with what it was worth.
    const size = MaxValuation.isGift(transaction) ? transaction.quantity * transaction.unitPrice || 0 : Math.abs(transaction.amount || 0);
    const { type } = transaction;
    if (type === 'valuation') return { amount: transaction.amount || 0, direction: 0 };
    if (type === 'deposit' || (type === 'buy' && hasAutomaticValues(account))) return { amount: size, direction: 1 };
    if (type === 'withdrawal' || (type === 'sell' && hasAutomaticValues(account))) return { amount: -size, direction: -1 };
    return { amount: size, direction: 0 };
  }

  // "Buy", or "Gift" for metal that was one.
  function typeName(transaction) {
    return MaxValuation.isGift(transaction) ? translate('Gift') : TYPE_NAMES[transaction.type] || transaction.type;
  }

  // The transaction the form's fields make, as ApiClient sends it, or { fieldErrors } with a
  // message per field.
  //   input: { type, date, amount, symbol, quantity, unitPrice, fee, total, notes }; a number is
  //     null when its field is empty and NaN when it is not a number. total takes the place of fee
  //     in an account that holdsShares(). For metal also origin (ORIGINS), and with another one than
  //     'bought', marketPrice in place of unitPrice and fee: that of a gram that day, null when it
  //     could not be loaded.
  //   existing: the transaction being changed, or null for a new one.
  //   transactions: the user's; today: 'YYYY-MM-DD'.
  //   knownSymbols: a Set of the symbols that have a market price, or null when it could not be
  //     loaded; for an account that holdsShares().
  function build(account, input, { existing = null, transactions = [], today, knownSymbols = null }) {
    const fieldErrors = {};
    const { type, date } = input;
    const isMetal = isMetalAccount(account);

    const dateChanged = !existing || existing.date !== date;
    const hasOpening = Boolean(account.openingValue) || Boolean(account.openingQuantity);
    if (!date) fieldErrors.date = translate('Pick the day it happened.');
    else if (dateChanged && date > today) fieldErrors.date = translate('Pick today or an earlier day.');
    else if (dateChanged && hasOpening && date < account.openingDate) {
      const values = { date: account.openingDate };
      fieldErrors.date = isMetal
        ? translate('The account is tracked from {date}, with what it held then. Pick that day or a later one, or add the grams to those it started with (its pencil).', values)
        : translate('The account is tracked from {date}, with what it held then. Pick that day or a later one.', values);
    }

    const transaction = { accountId: account.id, type, date, amount: 0, symbol: null, quantity: null, unitPrice: null, fee: null, notes: input.notes || '' };

    if (isTrade(type)) {
      const { quantity, total } = input;
      const isPaidInTotal = holdsShares(account);
      const isPriced = !(isMetal && type === 'buy' && input.origin && input.origin !== 'bought');
      const unitPrice = isPriced ? input.unitPrice : input.marketPrice;
      let fee = isPriced ? input.fee : null;
      const symbol = isMetal ? null : (input.symbol || '').trim().toUpperCase();
      if (!isMetal && !symbol) fieldErrors.symbol = isPaidInTotal ? translate('Pick a stock or fund from the list.') : translate('Enter the symbol, for example AAPL or NESN.SW.');
      else if (isPaidInTotal && type === 'buy' && !transactions.some((other) => other.accountId === account.id && other.symbol === symbol)) {
        if (!knownSymbols) fieldErrors.symbol = translate('The list of stocks and funds could not be loaded. Try again in a moment.');
        else if (!knownSymbols.has(symbol)) fieldErrors.symbol = translate('Pick a stock or fund from the list: Liberty Finance has no market price for {symbol}.', { symbol });
      }
      if (!(quantity > 0)) fieldErrors.quantity = isMetal ? translate('Enter the grams, for example 31.1.') : translate('Enter how many shares, for example 12.');
      else if (hasAutomaticValues(account) && type === 'sell' && date) {
        // What such an account holds is all recorded (its opening grams too), so more cannot be sold.
        const others = transactions.filter((other) => other.accountId === account.id && !(existing && other.id === existing.id));
        const holding = MaxValuation.holdingsOf(others, date).find((item) => item.symbol === symbol);
        const held = isMetal ? MaxValuation.metalGrams(account, others, date) : holding ? holding.shares : 0;
        const heldText = MaxFormat.number(held, { maximumFractionDigits: 6 });
        if (quantity > held + SMALLEST_QUANTITY) {
          if (isMetal) fieldErrors.quantity = translate('The account held {quantity} g that day.', { quantity: heldText });
          else fieldErrors.quantity = symbol ? translate('The account held {quantity} of {symbol} that day.', { quantity: heldText, symbol }) : translate('The account held {quantity} of these shares that day.', { quantity: heldText });
        }
      }
      if (!(unitPrice > 0)) {
        if (isPriced) fieldErrors.unitprice = translate('Enter a price above 0.') + (isMetal && type === 'buy' ? ' ' + translate('For a gift, or a price you don’t remember, pick it above.') : '');
        else fieldErrors.origin = translate('The market price could not be loaded. Try again in a moment.');
      }
      if (isPaidInTotal) {
        const isBuy = type === 'buy';
        fee = quantity > 0 && unitPrice > 0 && total != null && !Number.isNaN(total) ? tradeFee(type, quantity, unitPrice, total, account.currency) : 0;
        if (total == null || Number.isNaN(total) || (isBuy && total === 0)) fieldErrors.total = isBuy ? translate('Enter all you paid, with the fees.') : translate('Enter what you received, after the fees.');
        else if (fee == null) {
          const values = { amount: MaxFormat.money(quantity * unitPrice, account.currency) };
          fieldErrors.total = isBuy
            ? translate('Less than the shares cost ({amount}). Check the shares, the price and the total.', values)
            : translate('More than the shares brought ({amount}). Check the shares, the price and the total.', values);
        }
      } else if (Number.isNaN(fee)) fieldErrors.fee = translate('Enter the fee from 0 up, or leave it empty.');
      else if (type === 'sell' && quantity > 0 && unitPrice > 0 && (fee || 0) > quantity * unitPrice) fieldErrors.fee = translate('The fee is more than the sale brings.');

      // The stored amount stays when nothing it comes from changed: a bank's own rounding is kept.
      const sameTrade =
        existing && existing.type === type && existing.quantity === quantity && existing.unitPrice === unitPrice && (existing.fee || 0) === (fee || 0) && !MaxValuation.isGift(existing);
      let amount = sameTrade ? existing.amount : tradeAmount(type, quantity, unitPrice, fee);
      if (isPaidInTotal) amount = type === 'buy' ? total : -total || 0;
      else if (!isPriced && input.origin === 'gift') amount = 0;
      Object.assign(transaction, { symbol, quantity, unitPrice, fee, amount });
    } else if (type === 'valuation') {
      if (input.amount == null || Number.isNaN(input.amount)) fieldErrors.amount = translate('Enter what the account is worth, for example 1250.50.');
      transaction.amount = input.amount;
    } else {
      if (!(input.amount > 0)) fieldErrors.amount = translate('Enter an amount above 0, for example 1250.50.');
      transaction.amount = type === 'withdrawal' ? -input.amount : input.amount;
    }

    return Object.keys(fieldErrors).length ? { fieldErrors } : { transaction };
  }

  return { TYPE_NAMES, ORIGINS, isTrade, isMetalAccount, hasAutomaticValues, holdsShares, takesTransactions, takesTrades, typesFor, typeName, tradeAmount, tradeFee, latestFirst, movement, build };
})();
