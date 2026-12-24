/* ===== The flag of an asset (max/js/game-flags.js) =====
 *
 * The country is the one of the exchange, as on the Wall Street page: ASML in New York is a share
 * of the United States. Crypto and metals trade around the clock, in no country, and have no flag.
 * No page access: a plain function.
 */

const GameFlags = (() => {
  // The exchanges of the game by name: the file in flags/ and the country.
  const EXCHANGES = {
    'New York': ['us', 'United States'],
    'Zürich': ['ch', 'Switzerland'],
    Frankfurt: ['de', 'Germany'],
    Paris: ['fr', 'France'],
    Amsterdam: ['nl', 'Netherlands'],
    Brussels: ['be', 'Belgium'],
    Milan: ['it', 'Italy'],
    Madrid: ['es', 'Spain'],
    London: ['gb', 'United Kingdom'],
    Copenhagen: ['dk', 'Denmark'],
    Stockholm: ['se', 'Sweden'],
    Oslo: ['no', 'Norway'],
    Toronto: ['ca', 'Canada'],
    Tokyo: ['jp', 'Japan'],
    'Hong Kong': ['hk', 'Hong Kong'],
    Shanghai: ['cn', 'China'],
    Shenzhen: ['cn', 'China'],
    Seoul: ['kr', 'South Korea'],
    Taipei: ['tw', 'Taiwan'],
    Mumbai: ['in', 'India'],
    Singapore: ['sg', 'Singapore'],
    Sydney: ['au', 'Australia'],
    Riyadh: ['sa', 'Saudi Arabia'],
  };

  // { file, country }, or null for an exchange without one.
  function of(exchange) {
    const [code, country] = EXCHANGES[exchange] || [];
    return code ? { file: 'flags/' + code + '.svg', country } : null;
  }

  return { of, exchanges: Object.keys(EXCHANGES) };
})();
