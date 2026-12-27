/* ===== Max status report (js/status-report.js) =====
 *
 * What the status tab (mgmt.html#status) makes of the API's answer (GET /admin/activity): whether
 * Liberty Finance works, what looks unusual, and who uses it. No page access.
 */

const MaxStatus = (() => {
  const DAY_MS = 86400000;
  // Wrong passwords that nobody types by accident: for one user, and for users that do not exist.
  const UNUSUAL_WRONG_PASSWORDS = 5;
  const UNUSUAL_UNKNOWN_LOGINS = 10;

  function countOf(count, singular, plural) {
    return count + ' ' + (count === 1 ? singular : plural);
  }

  // "GET /profiles/{id}, 500". The API gives no address for an error of its background work.
  function placeOf(error) {
    if (!error.path) return 'Background work';
    return error.method + ' ' + error.path + (error.statusCode ? ', ' + error.statusCode : '');
  }

  function readErrors(errors) {
    return errors.map((error) => ({
      message: error.message,
      place: placeOf(error),
      count: error.count,
      users: error.users,
      firstAt: Date.parse(error.firstAt),
      lastAt: Date.parse(error.lastAt),
      stackTrace: error.stackTrace || null,
    }));
  }

  // What an address did, in words.
  function deedsOf(client) {
    const deeds = [];
    if (client.wrongPasswords) deeds.push(countOf(client.wrongPasswords, 'wrong password', 'wrong passwords'));
    if (client.tooManyRequests) deeds.push('stopped for too many requests');
    if (client.turnedAway) deeds.push(countOf(client.turnedAway, 'request', 'requests') + ' turned away');
    return deeds;
  }

  // From which country and region somebody registered. The API gives the first place known since then:
  // seen more than a day later, it may be another one, and the text says so.
  function signUpPlaceOf({ country, region, createdAt, placeSeenAt }) {
    if (!country) return 'Unknown Place';
    const place = [region, country].filter((name, index, names) => name && names.indexOf(name) === index).join(', ');
    return Date.parse(placeSeenAt) - Date.parse(createdAt) > DAY_MS ? 'later seen in ' + place : place;
  }

  // Everything the tab shows. level: 'good', 'attention' or 'problem', the worst of `reasons`.
  function createReport(activity, now) {
    const { days, totals } = activity;
    const reasons = [];
    const addReason = (level, text) => reasons.push({ level, text });
    const crashes = readErrors(activity.crashes);
    const accounts = activity.accounts.map((account) => ({
      username: account.username,
      wrongPasswords: account.wrongPasswords,
      lastWrongAt: account.lastWrongAt ? Date.parse(account.lastWrongAt) : null,
      lockedUntil: account.lockedUntil ? Date.parse(account.lockedUntil) : null,
    }));
    const clients = activity.clients.map((client) => ({
      address: client.clientAddress,
      place: [client.city, client.country].filter(Boolean).join(', '),
      organization: client.organization,
      requests: client.requests,
      lastAt: Date.parse(client.lastAt),
      deeds: deedsOf(client),
    }));

    if (totals.crashes) {
      const isRecent = crashes.some((crash) => now - crash.lastAt < DAY_MS);
      addReason(isRecent ? 'problem' : 'attention', countOf(totals.crashes, 'error', 'errors') + (isRecent ? ', the last one in the last 24 hours.' : ', none in the last 24 hours.'));
    }
    for (const account of accounts) {
      const tries = countOf(account.wrongPasswords, 'wrong password', 'wrong passwords') + ' for ' + account.username;
      if (account.lockedUntil > now) addReason('attention', tries + ', who is locked now.');
      else if (account.wrongPasswords >= UNUSUAL_WRONG_PASSWORDS) addReason('attention', tries + '.');
    }
    if (totals.unknownLogins >= UNUSUAL_UNKNOWN_LOGINS) addReason('attention', totals.unknownLogins + ' tries to sign in as somebody who has no login.');
    const guessers = activity.clients.filter((client) => client.wrongPasswords >= UNUSUAL_WRONG_PASSWORDS).length;
    if (guessers) addReason('attention', countOf(guessers, 'address', 'addresses') + ' tried many passwords.');
    const stopped = activity.clients.filter((client) => client.tooManyRequests).length;
    if (stopped) addReason('attention', countOf(stopped, 'address was', 'addresses were') + ' stopped for too many requests.');
    if (totals.fullDays) addReason('attention', 'So many requests on ' + countOf(totals.fullDays, 'day', 'days') + ' that not all were written down.');

    reasons.sort((first, second) => (second.level === 'problem') - (first.level === 'problem'));
    return {
      days,
      totals,
      reasons,
      level: reasons.length ? reasons[0].level : 'good',
      crashes,
      refusals: readErrors(activity.refusals),
      accounts,
      clients,
      // Only the days on which something happened, the latest first.
      eventfulDays: activity.timeline.filter((day) => day.crashes || day.wrongPasswords).reverse(),
      activeUsers: activity.activeUsers.map(({ username, visits, lastVisitAt }) => ({ username, visits, lastVisitAt: Date.parse(lastVisitAt) })),
      latestSignUps: activity.latestSignUps.map((signUp) => ({
        username: signUp.username,
        createdAt: Date.parse(signUp.createdAt),
        place: signUpPlaceOf(signUp),
      })),
    };
  }

  return { createReport };
})();
