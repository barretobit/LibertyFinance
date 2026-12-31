/* ===== Max assets (js/assets.js) =====
 *
 * The rules of the assets (a home, a car) of Real Estate and Tangible Asset accounts, for the
 * portfolios page: what the forms' fields make (or what is wrong with them), what an asset is
 * worth today, what it gained and how a year changes it. No page access: plain functions, tested in
 * tests/max-assets.test.js. What an asset adds to its account: MaxValuation.assetOwnedValue().
 *
 * As the LibertyFinance API stores them:
 *   - an asset: name, currency, purchase date and value, buying costs (tax, notary, agent),
 *     DepreciationPercent (what it loses a year, in % of its value; negative when it gains) and
 *     OwnershipPercent. SaleDate and SaleValue once sold, both null until then. MortgageAtPurchase
 *     is from before the loans: kept as it is, and read only for an asset without loans.
 *   - its loans, the mortgages: name, and whether what is owed goes down by itself every month
 *     (goesDown), by a rate and a monthly payment. See MaxValuation.loanOwed().
 *   - its history: dated amounts of a kind, each applying from its date on. 'value' is the full market
 *     value, before the mortgages, one a day; 'mortgage' the balance of the loan loanId, one per loan
 *     and day.
 * All amounts are for the whole asset (100%), whatever share of it is the user's.
 */

const MaxAssets = (() => {
  const { translate } = MaxLanguage;
  const REAL_ESTATE = 'Real Estate';
  // What a year does to the value: the choices of the form.
  const YEARLY_CHANGES = [
    ['same', translate('Stays the same')],
    ['loses', translate('Loses')],
    ['gains', translate('Gains')],
  ];
  const ENTRY_NAMES = { value: translate('Value'), mortgage: translate('Balance') };

  // ----- What is there -----

  function isSold(asset, today) {
    return Boolean(asset.saleDate) && asset.saleDate <= today;
  }

  // The history of one asset, the latest first.
  function entriesOf(assetHistory, assetId) {
    return assetHistory.filter((entry) => entry.assetId === assetId).sort((first, second) => second.date.localeCompare(first.date) || second.id - first.id);
  }

  // The balances on the day of the purchase: the mortgages it was bought with. They move with it.
  function balancesAtPurchase(asset, entries) {
    return entries.filter((entry) => entry.kind === 'mortgage' && entry.date === asset.purchaseDate);
  }

  // Mortgages show for real estate, and for another asset that already has one.
  function takesMortgage(account, asset, entries = []) {
    return account.type === REAL_ESTATE || Boolean(asset && asset.mortgageAtPurchase) || entries.some((entry) => entry.kind === 'mortgage');
  }

  // The loans of one asset, the oldest first.
  function loansOf(loans, assetId) {
    return loans.filter((loan) => loan.assetId === assetId).sort((first, second) => first.id - second.id);
  }

  // DepreciationPercent as the form's choice and a percent from 0 up.
  function yearlyChange(depreciationPercent) {
    if (!depreciationPercent) return { choice: 'same', percent: 0 };
    return { choice: depreciationPercent > 0 ? 'loses' : 'gains', percent: Math.abs(depreciationPercent) };
  }

  // What an asset is worth on `date`, in its currency: fullValue (100%, before the mortgage),
  // the mortgage owed (of all its loans), and ownedValue, what it adds to its account. All 0 once sold.
  // entries, loans: the asset's own.
  function worth(asset, entries, date, loans = []) {
    if (isSold(asset, date)) return { fullValue: 0, mortgage: 0, ownedValue: 0 };
    const withoutMortgage = { ...asset, mortgageAtPurchase: 0, ownershipPercent: 100 };
    const values = entries.filter((entry) => entry.kind === 'value');
    return {
      fullValue: MaxValuation.assetOwnedValue(withoutMortgage, values, date),
      mortgage: MaxValuation.mortgageOwed(asset, entries, date, loans),
      ownedValue: MaxValuation.assetOwnedValue(asset, entries, date, loans),
    };
  }

  // What the whole asset (100%) gained since the purchase: { amount, percent }, percent of the price
  // and the buying costs. endValue: its full value now, or what it was sold for.
  function gain(asset, endValue) {
    const cost = asset.purchaseValue + (asset.buyingCosts || 0);
    const amount = endValue - cost;
    return { amount, percent: (amount / cost) * 100 };
  }

  // What is owed, in percent of the full value; null without a mortgage or a value.
  function loanToValue({ fullValue, mortgage }) {
    return mortgage > 0 && fullValue > 0 ? (mortgage / fullValue) * 100 : null;
  }

  // The account's assets: those still owned first, the latest bought first, then those sold,
  // the latest sold first.
  function ofAccount(assets, accountId, today) {
    return assets
      .filter((asset) => asset.accountId === accountId)
      .sort((first, second) => {
        const firstSold = isSold(first, today);
        if (firstSold !== isSold(second, today)) return firstSold ? 1 : -1;
        const day = (asset) => (firstSold ? asset.saleDate : asset.purchaseDate);
        return day(second).localeCompare(day(first)) || second.id - first.id;
      });
  }

  // ----- What the forms make -----
  // A number in `input` is null when its field is empty and NaN when it is not a number.
  // `day` writes a date for a message.

  // The asset the form's fields make, as ApiClient sends it, or { fieldErrors }.
  //   input: { name, currency, purchaseDate, purchaseValue, buyingCosts, yearlyChange (a choice of
  //     YEARLY_CHANGES), yearlyPercent, ownership }
  //   existing: the asset being changed (its sale and its old mortgage are kept), or null; entries:
  //     its history.
  function build(account, input, { existing = null, entries = [], today, day = String }) {
    const fieldErrors = {};
    const { name, purchaseDate, purchaseValue, buyingCosts, yearlyPercent, ownership } = input;

    if (!name) fieldErrors.name = translate('Enter a name for the asset.');
    if (!(purchaseValue > 0)) fieldErrors.purchasevalue = translate('Enter the full price, above 0, for example 25000.');

    // Those it was bought with move with the purchase.
    const moving = existing ? balancesAtPurchase(existing, entries) : [];
    const staying = entries.filter((entry) => !moving.includes(entry));
    const firstEntryDate = staying.reduce((first, entry) => (!first || entry.date < first ? entry.date : first), null);
    if (!purchaseDate) fieldErrors.purchasedate = translate('Pick the day it was bought.');
    else if (!existing || existing.purchaseDate !== purchaseDate) {
      if (purchaseDate > today) fieldErrors.purchasedate = translate('Pick today or an earlier day.');
      else if (existing && existing.saleDate && purchaseDate > existing.saleDate) fieldErrors.purchasedate = translate('It was sold on {day}. Pick that day or an earlier one.', { day: day(existing.saleDate) });
      else if (firstEntryDate && purchaseDate > firstEntryDate) fieldErrors.purchasedate = translate('Its history starts on {day}. Pick that day or an earlier one.', { day: day(firstEntryDate) });
      else if (moving.some((balance) => staying.some((entry) => entry.kind === 'mortgage' && entry.loanId === balance.loanId && entry.date === purchaseDate))) {
        fieldErrors.purchasedate = translate('A mortgage has another balance on that day. Pick an earlier day.');
      }
    }

    if (Number.isNaN(buyingCosts)) fieldErrors.buyingcosts = translate('Enter the costs from 0 up, or leave it empty.');
    const changes = input.yearlyChange !== 'same';
    if (changes && !(yearlyPercent > 0 && yearlyPercent <= 100)) fieldErrors.yearlypercent = translate('Enter a percent above 0, at most 100, or pick “Stays the same”.');
    if (!(ownership > 0 && ownership <= 100)) fieldErrors.ownership = translate('Enter your share as a percent above 0, at most 100.');
    if (Object.keys(fieldErrors).length) return { fieldErrors };

    return {
      asset: {
        accountId: account.id,
        name,
        currency: input.currency,
        purchaseDate,
        purchaseValue,
        mortgageAtPurchase: existing && existing.mortgageAtPurchase ? existing.mortgageAtPurchase : null,
        buyingCosts: buyingCosts || 0,
        depreciationPercent: changes ? (input.yearlyChange === 'loses' ? yearlyPercent : -yearlyPercent) : 0,
        ownershipPercent: ownership,
        saleDate: existing ? existing.saleDate || null : null,
        saleValue: existing && existing.saleDate ? existing.saleValue : null,
      },
    };
  }

  // What is wrong with the first balance's date, a value's or the sale's: a message, or null.
  function dateError(asset, kind, date, { today, day }) {
    if (!date) return translate('Pick a day.');
    if (date > today) return translate('Pick today or an earlier day.');
    if (date < asset.purchaseDate) return translate('It was bought on {day}. Pick that day or a later one.', { day: day(asset.purchaseDate) });
    if (kind !== 'sale' && asset.saleDate && date >= asset.saleDate) return translate('It was sold on {day}. Pick an earlier day.', { day: day(asset.saleDate) });
    return null;
  }

  // The mortgage the form's fields make, with its first balance: { loan, balance: { date, amount } },
  // balance null for one that is there already, or { fieldErrors }.
  //   input: { name, amount, date, goesDown, ratePercent, monthlyPayment }; amount and date of a new one.
  //   existing: the loan being changed, or null; owed: what is owed of it today.
  function buildLoan(asset, input, { existing = null, owed = 0, today, day = String }) {
    const fieldErrors = {};
    const { name, amount, date, goesDown, ratePercent, monthlyPayment } = input;
    if (!name) fieldErrors.name = translate('Enter a name for the mortgage.');
    if (!existing) {
      if (!(amount > 0)) fieldErrors.amount = translate('Enter what is owed, above 0, for example 500000.');
      const wrongDate = dateError(asset, 'mortgage', date, { today, day });
      if (wrongDate) fieldErrors.date = wrongDate;
    }
    if (goesDown) {
      if (!(ratePercent >= 0 && ratePercent <= 100) || ratePercent == null) fieldErrors.rate = translate('Enter the rate of a year, from 0 to 100, for example 1.8.');
      if (!(monthlyPayment > 0)) fieldErrors.payment = translate('Enter what you pay a month, above 0.');
      else if (!fieldErrors.rate && monthlyPayment <= ((existing ? owed : amount || 0) * ratePercent) / 1200) {
        fieldErrors.payment = translate('This only covers the interest, so the debt would not go down. Enter the whole payment, or pick No above.');
      }
    }
    if (Object.keys(fieldErrors).length) return { fieldErrors };
    return {
      loan: { assetId: asset.id, name, goesDown: Boolean(goesDown), ratePercent: goesDown ? ratePercent : null, monthlyPayment: goesDown ? monthlyPayment : null },
      balance: existing ? null : { date, amount },
    };
  }

  // The date and amount of a value, a loan's balance or the sale of an asset ({ date, amount }), or
  // { fieldErrors }.
  //   kind: 'value', 'mortgage' or 'sale'; input: { date, amount, loanId (of a 'mortgage') }
  //   existing: the one being changed ({ id, date }), or null; entries: the asset's history.
  function buildEntry(asset, kind, input, { existing = null, entries = [], today, day = String }) {
    const fieldErrors = {};
    const { date, amount, loanId = null } = input;
    const isSameLine = (entry) => entry.kind === kind && (kind !== 'mortgage' || (entry.loanId || null) === loanId);
    if (amount == null || Number.isNaN(amount)) fieldErrors.amount = translate('Enter an amount from 0 up, for example 25000.');
    const wrongDate = date && existing && existing.date === date ? null : dateError(asset, kind, date, { today, day });
    if (wrongDate) fieldErrors.date = wrongDate;
    else if (kind !== 'sale' && entries.some((entry) => isSameLine(entry) && entry.date === date && !(existing && existing.id === entry.id))) {
      fieldErrors.date = kind === 'value' ? translate('There is a value on that day already. Change that one, or pick another day.') : translate('There is a balance on that day already. Change that one, or pick another day.');
    }
    return Object.keys(fieldErrors).length ? { fieldErrors } : { date, amount };
  }

  return { YEARLY_CHANGES, ENTRY_NAMES, isSold, entriesOf, loansOf, balancesAtPurchase, takesMortgage, yearlyChange, worth, gain, loanToValue, ofAccount, build, buildLoan, buildEntry };
})();
