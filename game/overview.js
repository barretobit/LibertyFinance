/* ===== Vaulty: overview figures =====
 *
 * The figures of the PORTFOLIO tab, from the days of a replay (GameEngine.replay) and its state: how the net worth
 * moved over a period, month by month, what it is made of, and what each holding did today. A day's net worth return leaves out the money put in
 * that day (what was saved from the salary), so it measures only what prices, dividends, fees and taxes did; days
 * chain into a time-weighted return that can stand against the SMI with its dividends over the same days.
 * Pure: no DOM, so it can be tested in plain node.
 */

const GameOverview = (() => {
  // The PERIOD filter: months back from today, 'year' for this calendar year, null for the whole game.
  const RANGES = { '1M': 1, '3M': 3, '6M': 6, YTD: 'year', '1Y': 12, ALL: null };

  // The same day `months` months before `isoDate`, on the month's last day when it is shorter: 2026-03-31 -> 2026-02-28.
  function monthsBefore(isoDate, months) {
    const year = Number(isoDate.slice(0, 4));
    const month = Number(isoDate.slice(5, 7)) - 1 - months;
    const targetYear = year + Math.floor(month / 12);
    const targetMonth = ((month % 12) + 12) % 12;
    const lastDay = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate();
    const day = Math.min(Number(isoDate.slice(8, 10)), lastDay);
    return targetYear + '-' + String(targetMonth + 1).padStart(2, '0') + '-' + String(day).padStart(2, '0');
  }

  // The close a period is measured from: a date, or null to start from the start cash.
  function rangeBaseDate(range, today) {
    const months = RANGES[range];
    if (months == null) return null;
    if (months === 'year') return (Number(today.slice(0, 4)) - 1) + '-12-31';
    return monthsBefore(today, months);
  }

  // Each day's net worth return: its change without the money put in that day, over the day before's net worth.
  // The first day is measured from the start cash. A day after a net worth at or below zero counts as no move.
  function dailyReturns(days, startCash) {
    return days.map((day, index) => {
      const previous = index > 0 ? days[index - 1] : { netWorth: startCash, moneyIn: startCash };
      if (!(previous.netWorth > 0)) return 0;
      return (day.netWorth - previous.netWorth - (day.moneyIn - previous.moneyIn)) / previous.netWorth;
    });
  }

  // The day TODAY is measured from: the day before the last market day, which is the latest of `closeDates` (the
  // closes the market holdings are priced at today). Prices are daily closes, so before today's close is in, TODAY
  // shows the last market day's move instead of nothing. Without a close, the day before today.
  function todayBaseDate(closeDates, today) {
    const lastClose = closeDates.reduce((latest, date) => (date > latest ? date : latest), '') || today;
    return GameEngine.addDays(lastClose, -1);
  }

  // How the net worth moved since the close of `baseDate`, without the money put in since: { gainChf, returnRate }.
  // A base before the first day is the start cash. A base net worth at or below zero counts as no move.
  function sinceClose(days, baseDate, startCash) {
    const last = days[days.length - 1];
    const base = days.find((day) => day.date === baseDate) || { netWorth: startCash, moneyIn: startCash };
    const gainChf = (last.netWorth - base.netWorth) - (last.moneyIn - base.moneyIn);
    return { gainChf: gainChf, returnRate: base.netWorth > 0 ? gainChf / base.netWorth : 0 };
  }

  // The figures of the days after `base` up to `last`: base is a day of the replay, or the start (start cash, no
  // close yet). `returns` are the daily returns of those days; fallbackBenchmarkIndex stands in for a base without an SMI close.
  function measure(base, last, returns, fallbackBenchmarkIndex) {
    const savedChf = last.moneyIn - base.moneyIn;
    const changeChf = last.netWorth - base.netWorth;
    const growth = returns.reduce((product, value) => product * (1 + value), 1);
    const baseIndex = base.benchmarkIndex != null ? base.benchmarkIndex : fallbackBenchmarkIndex;
    return {
      savedChf: savedChf,
      changeChf: changeChf,
      gainChf: changeChf - savedChf,
      timeWeightedReturn: growth - 1,
      benchmarkReturn: baseIndex > 0 && last.benchmarkIndex != null ? last.benchmarkIndex / baseIndex - 1 : null,
    };
  }

  // The first SMI close at or after `from` (an index into days), for a base without one.
  function firstBenchmarkIndex(days, from) {
    const day = days.slice(from).find((item) => item.benchmarkIndex != null);
    return day ? day.benchmarkIndex : null;
  }

  // The net worth from the close of `baseDate` (the last day on or before it; null or before the game: the start
  // cash) to the last day, or null without days: { baseDate (null for the start), startNetWorthChf, endNetWorthChf,
  // savedChf, changeChf, gainChf, timeWeightedReturn, benchmarkReturn, series }. The series starts at the base close
  // (the first day when measured from the start): { date, netWorthChf, moneyInChf, benchmarkChf (the same money in
  // the SMI), return and benchmarkReturn since the base }.
  function period(days, startCash, baseDate) {
    if (!days.length) return null;
    const returns = dailyReturns(days, startCash);
    let baseIndex = -1;
    if (baseDate != null) for (let index = 0; index < days.length && days[index].date <= baseDate; index++) baseIndex = index;
    if (baseIndex === days.length - 1 && days.length > 1) baseIndex = days.length - 2;
    const start = { netWorth: startCash, moneyIn: startCash, benchmarkIndex: null };
    const base = baseIndex >= 0 ? days[baseIndex] : start;
    const firstIndex = baseIndex + 1;
    const benchmarkStart = firstBenchmarkIndex(days, Math.max(0, baseIndex));
    const indexBase = base.benchmarkIndex != null ? base.benchmarkIndex : benchmarkStart;
    let growth = 1;
    const point = (day, dayGrowth) => ({
      date: day.date, netWorthChf: day.netWorth, moneyInChf: day.moneyIn, benchmarkChf: day.benchmark,
      return: dayGrowth - 1, benchmarkReturn: indexBase > 0 && day.benchmarkIndex != null ? day.benchmarkIndex / indexBase - 1 : null,
    });
    const series = baseIndex >= 0 ? [point(base, 1)] : [];
    for (let index = firstIndex; index < days.length; index++) {
      growth *= 1 + returns[index];
      series.push(point(days[index], growth));
    }
    const last = days[days.length - 1];
    return Object.assign({
      baseDate: baseIndex >= 0 ? base.date : null,
      startNetWorthChf: base.netWorth,
      endNetWorthChf: last.netWorth,
      series: series,
    }, measure(base, last, returns.slice(firstIndex), benchmarkStart));
  }

  // Each calendar month of the game, oldest first: { month ('2026-03'), lastDate (its last day in the game), savedChf, changeChf, gainChf,
  // timeWeightedReturn, benchmarkReturn }, measured from the last close of the month before (the first month from
  // the start cash). The current month runs to the last day.
  function months(days, startCash) {
    const returns = dailyReturns(days, startCash);
    const result = [];
    let first = 0;
    while (first < days.length) {
      const month = days[first].date.slice(0, 7);
      let last = first;
      while (last + 1 < days.length && days[last + 1].date.slice(0, 7) === month) last++;
      const base = first > 0 ? days[first - 1] : { netWorth: startCash, moneyIn: startCash, benchmarkIndex: null };
      result.push(Object.assign({ month: month, lastDate: days[last].date }, measure(base, days[last], returns.slice(first, last + 1), firstBenchmarkIndex(days, first))));
      first = last + 1;
    }
    return result;
  }

  // The months by year, newest year first: { year, months (12, null where the game has no such month),
  // timeWeightedReturn (the year's months chained) }.
  function years(monthList) {
    const byYear = new Map();
    monthList.forEach((item) => {
      const year = item.month.slice(0, 4);
      if (!byYear.has(year)) byYear.set(year, new Array(12).fill(null));
      byYear.get(year)[Number(item.month.slice(5, 7)) - 1] = item;
    });
    return Array.from(byYear.keys()).sort().reverse().map((year) => ({
      year: year,
      months: byYear.get(year),
      timeWeightedReturn: byYear.get(year).reduce((product, item) => (item ? product * (1 + item.timeWeightedReturn) : product), 1) - 1,
    }));
  }

  // What the net worth is made of: { parts: [{ key, valueChf }], assetsChf, debtsChf, netWorthChf }. Parts with a
  // value above zero are owned, below zero owed. Holdings are investments (stocks, ETFs, crypto, commodities and
  // metals) or real assets (cars, watches, art and homes); open trades are day trades, shorts and options. Cash
  // below zero is owed. `isTangible` tells a real asset's class.
  function balanceSheet(state, isTangible) {
    const sum = (list, value) => list.reduce((total, item) => total + value(item), 0);
    const holdings = (tangible) => sum(state.positions.filter((position) => isTangible(position.class) === tangible), (position) => position.valueChf);
    const openTradesChf = sum(state.dayTrades, (trade) => trade.amountChf) +
      sum(state.shorts, (short) => short.heldChf - short.valueChf) +
      sum(state.options, (option) => (option.written ? -option.priceChf : option.priceChf) * option.quantity + option.heldChf);
    const parts = [
      { key: 'cash', valueChf: state.cash },
      { key: 'investments', valueChf: holdings(false) },
      { key: 'real-assets', valueChf: holdings(true) },
      { key: 'open-trades', valueChf: openTradesChf },
      { key: 'mortgages', valueChf: -state.mortgageChf },
      { key: 'loan', valueChf: -state.loanChf },
    ];
    const assetsChf = sum(parts, (part) => Math.max(0, part.valueChf));
    const debtsChf = sum(parts, (part) => Math.max(0, -part.valueChf));
    return { parts: parts, assetsChf: assetsChf, debtsChf: debtsChf, netWorthChf: assetsChf - debtsChf };
  }

  // What each holding did since the close before (`previousPositions`, a replay to that day), by symbol:
  // { changeChf, baseChf }. Units held then count from their value at that close; units bought since count from what
  // they cost with their fees. Units sold since are left out. shortcut: a holding both bought and sold on the same
  // day counts its bought units at the average cost it had before; fine while that is rare.
  function holdingMoves(positions, previousPositions) {
    const before = new Map(previousPositions.map((position) => [position.symbol, position]));
    const moves = new Map();
    positions.forEach((position) => {
      const previous = before.get(position.symbol);
      const previousQuantity = previous ? previous.quantity : 0;
      const heldQuantity = Math.min(previousQuantity, position.quantity);
      const heldBaseChf = previous ? previous.unitValueChf * heldQuantity : 0;
      const boughtCostChf = position.quantity > heldQuantity
        ? position.costChf - (previous ? previous.costChf * heldQuantity / previousQuantity : 0) : 0;
      const baseChf = heldBaseChf + boughtCostChf;
      moves.set(position.symbol, { changeChf: position.valueChf - baseChf, baseChf: baseChf });
    });
    return moves;
  }

  return { RANGES, monthsBefore, rangeBaseDate, dailyReturns, todayBaseDate, sinceClose, period, months, years, balanceSheet, holdingMoves };
})();

if (typeof module !== 'undefined') module.exports = GameOverview;
