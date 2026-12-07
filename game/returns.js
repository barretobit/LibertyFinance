/* ===== Vaulty: returns of the holdings =====
 *
 * The figures of the INVESTMENTS card, from the days of a replay (GameEngine.replay): what the holdings made in CHF,
 * and how they did day by day. A day's return is time-weighted in two steps: yesterday's holdings at today's
 * prices plus today's dividends after tax, then today's trades, which happen at the close and so only count by
 * their fees and taxes. How much is bought or sold therefore does not move it, only prices, wear, dividends, fees
 * and taxes do, which lets it stand against the SMI over the same days. Long holdings only: shorts, options and
 * day trades are not in it. Pure: no DOM, so it can be tested in plain node.
 */

const GameReturns = (() => {
  const DAYS_A_YEAR = 365.25;
  // Rounding noise of a day without trades, in CHF.
  const NOISE_CHF = 1e-6;

  // What the holdings made by the end of `day`: their value over their cost, the gains of sales and the dividends.
  function gainOn(day) {
    return day.holdingsChf - day.holdingsCostChf + day.realizedChf + day.holdingsIncomeChf;
  }

  function standardDeviation(values) {
    const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
    const variance = values.reduce((sum, value) => sum + (value - mean) * (value - mean), 0) / (values.length - 1);
    return Math.sqrt(variance);
  }

  // The returns of the holdings from the first day something was bought, or null before that:
  // { since, series: [{ date, gainChf, dayReturn, cumulativeReturn, benchmarkReturn }], gainChf, unrealizedChf,
  //   unrealizedReturn (on cost, null with nothing held), realizedChf, incomeChf, timeWeightedReturn, benchmarkReturn,
  //   bestDay and worstDay ({ date, value }, null without a day up or down), maxDrawdown, volatility (a year, null
  //   under two days held) }. Returns are ratios: 0.05 is 5%. benchmarkReturn is the SMI's from the same first close.
  function performance(days) {
    const first = days.findIndex((day) => day.holdingsBoughtChf > 0 || day.holdingsChf > 0);
    if (first < 0) return null;
    const startIndex = days[first].benchmarkIndex;
    const series = [];
    const marketReturns = [];
    let cumulative = 1;
    let peak = 1;
    let maxDrawdown = 0;
    let bestDay = null;
    let worstDay = null;
    for (let position = first; position < days.length; position++) {
      const day = days[position];
      const previous = position > 0 ? days[position - 1] : null;
      const previousChf = previous ? previous.holdingsChf : 0;
      const gainChf = gainOn(day);
      const incomeChf = day.holdingsIncomeChf - (previous ? previous.holdingsIncomeChf : 0);
      // Prices, wear and dividends move yesterday's holdings; what is left of the day's gain comes from its trades.
      const marketGainChf = day.holdingsOpenChf - previousChf + incomeChf;
      let tradeGainChf = gainChf - (previous ? gainOn(previous) : 0) - marketGainChf;
      if (Math.abs(tradeGainChf) < NOISE_CHF) tradeGainChf = 0;
      const marketReturn = previousChf > 0 ? marketGainChf / previousChf : 0;
      const tradeBaseChf = day.holdingsOpenChf + day.holdingsBoughtChf;
      const tradeReturn = tradeBaseChf > 0 ? tradeGainChf / tradeBaseChf : 0;
      const dayReturn = (1 + marketReturn) * (1 + tradeReturn) - 1;
      cumulative *= 1 + dayReturn;
      peak = Math.max(peak, cumulative);
      maxDrawdown = Math.min(maxDrawdown, cumulative / peak - 1);
      if (previousChf > 0) marketReturns.push(marketReturn);
      if (previousChf > 0 || day.holdingsBoughtChf > 0) {
        if (dayReturn > 0 && (!bestDay || dayReturn > bestDay.value)) bestDay = { date: day.date, value: dayReturn };
        if (dayReturn < 0 && (!worstDay || dayReturn < worstDay.value)) worstDay = { date: day.date, value: dayReturn };
      }
      series.push({
        date: day.date, gainChf: gainChf, dayReturn: dayReturn, cumulativeReturn: cumulative - 1,
        benchmarkReturn: startIndex > 0 && day.benchmarkIndex != null ? day.benchmarkIndex / startIndex - 1 : null,
      });
    }
    const last = days[days.length - 1];
    return {
      since: days[first].date,
      series: series,
      gainChf: gainOn(last),
      unrealizedChf: last.holdingsChf - last.holdingsCostChf,
      unrealizedReturn: last.holdingsCostChf > 0 ? last.holdingsChf / last.holdingsCostChf - 1 : null,
      realizedChf: last.realizedChf,
      incomeChf: last.holdingsIncomeChf,
      timeWeightedReturn: cumulative - 1,
      benchmarkReturn: series[series.length - 1].benchmarkReturn,
      bestDay: bestDay,
      worstDay: worstDay,
      maxDrawdown: maxDrawdown,
      // Every calendar day counts, weekends at no move, so a year has its 365.25 days.
      volatility: marketReturns.length >= 2 ? standardDeviation(marketReturns) * Math.sqrt(DAYS_A_YEAR) : null,
    };
  }

  return { performance };
})();

if (typeof module !== 'undefined') module.exports = GameReturns;
