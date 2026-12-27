/* ===== What the statistics page shows (js/stats-report.js) =====
 *
 * Turns the answer of the API's GET /stats into what mgmt.html#stats draws: places with a point on the
 * map, countries with their share, hours in the user's own time, names people know. No page access
 * and no calls, so it is tested (tests/max-stats-report.test.js). Needs js/world-map.js.
 */

const MaxStatsReport = (() => {
  const UNKNOWN_PLACE = 'Unknown Place';
  const MAXIMUM_AREAS = 8;

  // Other names of countries, as the locations may have them, and their name on the map.
  const COUNTRY_NAMES = {
    "Côte d'Ivoire": 'Ivory Coast',
    'Cape Verde': 'Cabo Verde',
    'Czech Republic': 'Czechia',
    'Democratic Republic of the Congo': 'DR Congo',
    'Republic of Korea': 'South Korea',
    'Republic of the Congo': 'Congo Republic',
    'Russian Federation': 'Russia',
    'The Netherlands': 'Netherlands',
    Türkiye: 'Turkey',
    'United States of America': 'United States',
    'Viet Nam': 'Vietnam',
  };

  // The API's areas (StatsStore.AreaOf) as Max calls them.
  const AREA_NAMES = {
    'asset-history': 'Asset History',
    auth: 'Sign In',
    game: 'VAULTY',
    style: 'Settings',
    preferences: 'Old Settings',
  };

  function countryIndex(name) {
    const nameOnMap = COUNTRY_NAMES[name] || name;
    return WorldMap.COUNTRIES.findIndex(([country]) => country === nameOnMap);
  }

  // position: null when nothing is known. When only the country is, its middle: the coordinates the
  // API then has are one point for the whole country as well, but not always in its middle.
  function positionOf({ region, city, latitude, longitude }, country) {
    const isKnown = latitude !== null && longitude !== null;
    if (isKnown && (region || city || country === -1)) return { latitude, longitude };
    if (country === -1) return null;
    const [, countryLatitude, countryLongitude] = WorldMap.COUNTRIES[country];
    return { latitude: countryLatitude, longitude: countryLongitude };
  }

  function placeOf(place) {
    const country = countryIndex(place.country);
    const name = place.city || place.region || place.country || UNKNOWN_PLACE;
    return {
      name,
      // "Zurich", "Switzerland"; nothing for a place that is only a country.
      detail: place.country && place.country !== name ? place.country : '',
      country,
      position: positionOf(place, country),
      isExact: Boolean(place.city || place.region) && place.latitude !== null,
      visits: place.visits,
      visitors: place.visitors,
      requests: place.requests,
      otherRequests: place.otherRequests,
    };
  }

  // Of each country with visits, how many it has next to the one with the most: 0 to 1, by its index.
  function countryShares(places) {
    const visits = new Map();
    for (const { country, visits: count } of places) {
      if (country !== -1 && count) visits.set(country, (visits.get(country) || 0) + count);
    }
    const most = Math.max(...visits.values());
    return new Map([...visits].map(([country, count]) => [country, count / most]));
  }

  // From UTC to the user's own time. timezoneOffset: as Date.getTimezoneOffset(), minutes behind UTC.
  function localHours(hours, timezoneOffset) {
    const shift = Math.round(-timezoneOffset / 60);
    return hours.map((_, hour) => hours[(((hour - shift) % 24) + 24) % 24]);
  }

  // The hour with the most requests, or null without any.
  function busiestHour(hours) {
    const most = Math.max(...hours);
    return most ? hours.indexOf(most) : null;
  }

  function areaName(name) {
    return AREA_NAMES[name] || name.charAt(0).toUpperCase() + name.slice(1);
  }

  // Each with its share of all, 0 to 1. More than maximum: the last ones together, as "Others".
  function sharesOf(entries, maximum = Infinity) {
    const total = entries.reduce((sum, { count }) => sum + count, 0);
    const shown = entries.length > maximum ? entries.slice(0, maximum - 1) : entries;
    const shownCount = shown.reduce((sum, { count }) => sum + count, 0);
    const all = shownCount < total ? [...shown, { name: 'Others', count: total - shownCount }] : shown;
    return all.map(({ name, count }) => ({ name, count, share: count / total }));
  }

  function create(answer, timezoneOffset) {
    const places = answer.places.map(placeOf);
    const hours = localHours(answer.hours, timezoneOffset);
    return {
      totals: answer.totals,
      timeline: answer.timeline,
      hours,
      busiestHour: busiestHour(hours),
      places,
      countryShares: countryShares(places),
      areas: sharesOf(answer.areas.map(({ name, count }) => ({ name: areaName(name), count })), MAXIMUM_AREAS),
      systems: sharesOf(answer.systems),
      browsers: sharesOf(answer.browsers),
    };
  }

  return { create, localHours, busiestHour, sharesOf };
})();
