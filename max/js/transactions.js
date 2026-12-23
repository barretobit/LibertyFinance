/* ===== Max transactions (max/js/transactions.js) =====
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
 * Trading shares moves money inside the account, so it does not change its value; an account with
 * automatic values (metal, or an investment account that follows its shares) is worth what it
 * holds at the market price instead, so it takes buys and sells only (see js/valuation.js). Real
 * estate and tangible assets are valued from their assets and take none.
 */

const MaxTransactions = (() => {
  const TYPE_NAMES = { deposit: 'DEPOSIT', withdrawal: 'WITHDRAWAL', valuation: 'VALUATION', buy: 'BUY', sell: 'SELL' };
  const MONEY_TYPES = ['deposit', 'withdrawal', 'valuation'];
  const TRADE_TYPES = ['buy', 'sell'];
  const ASSET_ACCOUNT_TYPES = ['Real Estate', 'Tangible Asset'];
  // Amounts are stored with 4 decimals, grams with 6: less than this is no difference.
  const AMOUNT_FACTOR = 10000;
  const SMALLEST_QUANTITY = 0.000001;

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

  function takesTransactions(account) {
    return !ASSET_ACCOUNT_TYPES.includes(account.type);
  }

  // The types a new transaction of the account can have, the first one picked. The type of an
  // `existing` one is offered too (stored by Luc, for example), so changing it keeps its type.
  function typesFor(account, existing) {
    let types = [...MONEY_TYPES, ...TRADE_TYPES];
    if (!takesTransactions(account)) types = [];
    else if (hasAutomaticValues(account)) types = [...TRADE_TYPES];
    else if (account.type === 'Cash Account') types = [...MONEY_TYPES];
    if (existing && !types.includes(existing.type)) types.push(existing.type);
    return types;
  }

  // What a trade costs (buy) or brings (sell, negative), the fee included.
  function tradeAmount(type, quantity, unitPrice, fee) {
    const price = quantity * unitPrice;
    const amount = type === 'buy' ? price + (fee || 0) : (fee || 0) - price;
    return Math.round(amount * AMOUNT_FACTOR) / AMOUNT_FACTOR || 0;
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
    const size = Math.abs(transaction.amount || 0);
    const { type } = transaction;
    if (type === 'valuation') return { amount: transaction.amount || 0, direction: 0 };
    if (type === 'deposit' || (type === 'buy' && hasAutomaticValues(account))) return { amount: size, direction: 1 };
    if (type === 'withdrawal' || (type === 'sell' && hasAutomaticValues(account))) return { amount: -size, direction: -1 };
    return { amount: size, direction: 0 };
  }

  // The transaction the form's fields make, as ApiClient sends it, or { fieldErrors } with a
  // message per field.
  //   input: { type, date, amount, symbol, quantity, unitPrice, fee, notes }; a number is null
  //     when its field is empty and NaN when it is not a number.
  //   existing: the transaction being changed, or null for a new one.
  //   transactions: the profile's; today: 'YYYY-MM-DD'.
  function build(account, input, { existing = null, transactions = [], today }) {
    const fieldErrors = {};
    const { type, date } = input;
    const isMetal = isMetalAccount(account);

    const dateChanged = !existing || existing.date !== date;
    const hasOpening = Boolean(account.openingValue) || Boolean(account.openingQuantity);
    if (!date) fieldErrors.date = 'Pick the day it happened.';
    else if (dateChanged && date > today) fieldErrors.date = 'Pick today or an earlier day.';
    else if (dateChanged && hasOpening && date < account.openingDate) {
      fieldErrors.date = 'The account is tracked from ' + account.openingDate + ', with what it held then. Pick that day or a later one.';
    }

    const transaction = { accountId: account.id, type, date, amount: 0, symbol: null, quantity: null, unitPrice: null, fee: null, notes: input.notes || '' };

    if (isTrade(type)) {
      const { quantity, unitPrice, fee } = input;
      const symbol = isMetal ? null : (input.symbol || '').trim().toUpperCase();
      if (!isMetal && !symbol) fieldErrors.symbol = 'Enter the symbol, for example AAPL or NESN.SW.';
      if (!(quantity > 0)) fieldErrors.quantity = isMetal ? 'Enter the grams, for example 31.1.' : 'Enter how many shares, for example 12.';
      else if (hasAutomaticValues(account) && type === 'sell' && date) {
        // What such an account holds is all recorded (its opening grams too), so more cannot be sold.
        const others = transactions.filter((other) => other.accountId === account.id && !(existing && other.id === existing.id));
        const holding = MaxValuation.holdingsOf(others, date).find((item) => item.symbol === symbol);
        const held = isMetal ? MaxValuation.metalGrams(account, others, date) : holding ? holding.shares : 0;
        const heldText = Number(held.toFixed(6)).toLocaleString('en-GB', { maximumFractionDigits: 6 }) + (isMetal ? ' g' : ' of ' + (symbol || 'these shares'));
        if (quantity > held + SMALLEST_QUANTITY) fieldErrors.quantity = 'The account held ' + heldText + ' that day.';
      }
      if (!(unitPrice > 0)) fieldErrors.unitprice = 'Enter a price above 0.';
      if (Number.isNaN(fee)) fieldErrors.fee = 'Enter the fee from 0 up, or leave it empty.';
      else if (type === 'sell' && quantity > 0 && unitPrice > 0 && (fee || 0) > quantity * unitPrice) fieldErrors.fee = 'The fee is more than the sale brings.';

      // The stored amount stays when nothing it comes from changed: a bank's own rounding is kept.
      const sameTrade =
        existing && existing.type === type && existing.quantity === quantity && existing.unitPrice === unitPrice && (existing.fee || 0) === (fee || 0);
      Object.assign(transaction, { symbol, quantity, unitPrice, fee, amount: sameTrade ? existing.amount : tradeAmount(type, quantity, unitPrice, fee) });
    } else if (type === 'valuation') {
      if (input.amount == null || Number.isNaN(input.amount)) fieldErrors.amount = 'Enter what the account is worth, for example 1250.50.';
      transaction.amount = input.amount;
    } else {
      if (!(input.amount > 0)) fieldErrors.amount = 'Enter an amount above 0, for example 1250.50.';
      transaction.amount = type === 'withdrawal' ? -input.amount : input.amount;
    }

    return Object.keys(fieldErrors).length ? { fieldErrors } : { transaction };
  }

  return { TYPE_NAMES, isTrade, isMetalAccount, hasAutomaticValues, takesTransactions, typesFor, tradeAmount, latestFirst, movement, build };
})();
