/* ===== Max assets (max/js/assets.js) =====
 *
 * The rules of the assets (a home, a car) of Real Estate and Tangible Asset accounts, for the
 * portfolios page: what the forms' fields make (or what is wrong with them), what an asset is
 * worth today and how a year changes it. No page access: plain functions, tested in
 * tests/max-assets.test.js. What an asset adds to its account: MaxValuation.assetOwnedValue().
 *
 * As the LibertyFinance API stores them:
 *   - an asset: name, currency, purchase date and value, mortgage at purchase (null without one),
 *     DepreciationPercent (what it loses a year, in % of its value; negative when it gains) and
 *     OwnershipPercent. SaleDate and SaleValue once sold, both null until then.
 *   - its history: dated amounts of a kind, each applying from its date on, one per kind and day.
 *     'value' is the full market value, before the mortgage; 'mortgage' the full mortgage owed.
 * All amounts are for the whole asset (100%), whatever share of it is the user's.
 */

const MaxAssets = (() => {
  const REAL_ESTATE = 'Real Estate';
  // What a year does to the value: the choices of the form.
  const YEARLY_CHANGES = [
    ['same', 'Stays the same'],
    ['loses', 'Loses'],
    ['gains', 'Gains'],
  ];
  const ENTRY_NAMES = { value: 'Value', mortgage: 'Mortgage', sale: 'Sale' };

  // ----- What is there -----

  function isSold(asset, today) {
    return Boolean(asset.saleDate) && asset.saleDate <= today;
  }

  // The history of one asset, the latest first.
  function entriesOf(assetHistory, assetId) {
    return assetHistory.filter((entry) => entry.assetId === assetId).sort((first, second) => second.date.localeCompare(first.date) || second.id - first.id);
  }

  // Mortgages show for real estate, and for another asset that already has one.
  function takesMortgage(account, asset, entries = []) {
    return account.type === REAL_ESTATE || Boolean(asset && asset.mortgageAtPurchase) || entries.some((entry) => entry.kind === 'mortgage');
  }

  // DepreciationPercent as the form's choice and a percent from 0 up.
  function yearlyChange(depreciationPercent) {
    if (!depreciationPercent) return { choice: 'same', percent: 0 };
    return { choice: depreciationPercent > 0 ? 'loses' : 'gains', percent: Math.abs(depreciationPercent) };
  }

  // What an asset is worth on `date`, in its currency: fullValue (100%, before the mortgage),
  // the mortgage owed, and ownedValue, what it adds to its account. All 0 once sold.
  function worth(asset, entries, date) {
    if (isSold(asset, date)) return { fullValue: 0, mortgage: 0, ownedValue: 0 };
    const withoutMortgage = { ...asset, mortgageAtPurchase: 0, ownershipPercent: 100 };
    const values = entries.filter((entry) => entry.kind === 'value');
    const mortgageEntry = entriesOf(entries, asset.id).find((entry) => entry.kind === 'mortgage' && entry.date <= date);
    return {
      fullValue: MaxValuation.assetOwnedValue(withoutMortgage, values, date),
      mortgage: mortgageEntry ? mortgageEntry.amount : asset.mortgageAtPurchase || 0,
      ownedValue: MaxValuation.assetOwnedValue(asset, entries, date),
    };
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
  //   input: { name, currency, purchaseDate, purchaseValue, mortgage, yearlyChange (a choice of
  //     YEARLY_CHANGES), yearlyPercent, ownership }
  //   existing: the asset being changed (its sale is kept), or null; entries: its history.
  function build(account, input, { existing = null, entries = [], today, day = String }) {
    const fieldErrors = {};
    const { name, purchaseDate, purchaseValue, mortgage, yearlyPercent, ownership } = input;

    if (!name) fieldErrors.name = 'Enter a name for the asset.';
    if (!(purchaseValue > 0)) fieldErrors.purchasevalue = 'Enter the full price, above 0, for example 25000.';

    const firstEntryDate = entries.reduce((first, entry) => (!first || entry.date < first ? entry.date : first), null);
    if (!purchaseDate) fieldErrors.purchasedate = 'Pick the day it was bought.';
    else if (!existing || existing.purchaseDate !== purchaseDate) {
      if (purchaseDate > today) fieldErrors.purchasedate = 'Pick today or an earlier day.';
      else if (existing && existing.saleDate && purchaseDate > existing.saleDate) fieldErrors.purchasedate = 'It was sold on ' + day(existing.saleDate) + '. Pick that day or an earlier one.';
      else if (firstEntryDate && purchaseDate > firstEntryDate) fieldErrors.purchasedate = 'Its history starts on ' + day(firstEntryDate) + '. Pick that day or an earlier one.';
    }

    if (Number.isNaN(mortgage)) fieldErrors.mortgage = 'Enter the mortgage from 0 up, or leave it empty.';
    const changes = input.yearlyChange !== 'same';
    if (changes && !(yearlyPercent > 0 && yearlyPercent <= 100)) fieldErrors.yearlypercent = 'Enter a percent above 0, at most 100, or pick Stays the same.';
    if (!(ownership > 0 && ownership <= 100)) fieldErrors.ownership = 'Enter your share as a percent above 0, at most 100.';
    if (Object.keys(fieldErrors).length) return { fieldErrors };

    return {
      asset: {
        accountId: account.id,
        name,
        currency: input.currency,
        purchaseDate,
        purchaseValue,
        mortgageAtPurchase: mortgage || null,
        depreciationPercent: changes ? (input.yearlyChange === 'loses' ? yearlyPercent : -yearlyPercent) : 0,
        ownershipPercent: ownership,
        saleDate: existing ? existing.saleDate || null : null,
        saleValue: existing && existing.saleDate ? existing.saleValue : null,
      },
    };
  }

  // The date and amount of a value, a mortgage or the sale of an asset ({ date, amount }), or
  // { fieldErrors }.
  //   kind: 'value', 'mortgage' or 'sale'; input: { date, amount }
  //   existing: the one being changed ({ id, date }), or null; entries: the asset's history.
  function buildEntry(asset, kind, input, { existing = null, entries = [], today, day = String }) {
    const fieldErrors = {};
    const { date, amount } = input;
    if (amount == null || Number.isNaN(amount)) fieldErrors.amount = 'Enter an amount from 0 up, for example 25000.';
    if (!date) fieldErrors.date = 'Pick a day.';
    else if (!existing || existing.date !== date) {
      if (date > today) fieldErrors.date = 'Pick today or an earlier day.';
      else if (date < asset.purchaseDate) fieldErrors.date = 'It was bought on ' + day(asset.purchaseDate) + '. Pick that day or a later one.';
      else if (kind !== 'sale' && asset.saleDate && date >= asset.saleDate) fieldErrors.date = 'It was sold on ' + day(asset.saleDate) + '. Pick an earlier day.';
      else if (kind !== 'sale' && entries.some((entry) => entry.kind === kind && entry.date === date && !(existing && existing.id === entry.id))) {
        fieldErrors.date = 'There is a ' + kind + ' on that day already. Change that one, or pick another day.';
      }
    }
    return Object.keys(fieldErrors).length ? { fieldErrors } : { date, amount };
  }

  return { YEARLY_CHANGES, ENTRY_NAMES, isSold, entriesOf, takesMortgage, yearlyChange, worth, ofAccount, build, buildEntry };
})();
