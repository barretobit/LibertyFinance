/* ===== Max status tab (mgmt.html#status) =====
 *
 * Whether Liberty Finance works: asks the API for the errors and the unusual activity of the last
 * days (GET /admin/activity) and draws the report of js/status-report.js, also how many users there
 * are, who is active and who registered last. The API answers administrators only. It only reads.
 * js/mgmt.js opens the tab.
 */

const MaxStatusTab = (() => {
  const { byId, momentOf, numberText, countText, drawFacts, drawVerdict, message, drawList } = MaxManagementView;
  const SIGN_IN_PAGE = 'sign-in.html';
  const REFUSALS_SHOWN = 15;
  const ACTIVE_USERS_SHOWN = 10;

  const loadingView = byId('status-loading');
  const errorView = byId('status-error');
  const contentView = byId('status-content');
  const refreshButton = byId('status-refresh');
  const periodButtons = [...byId('panel-status').querySelectorAll('[data-days]')];

  let days = 7;
  // The latest question: an answer to an earlier one is not shown.
  let asked = 0;
  let loading = false;

  function showView(shown) {
    for (const view of [loadingView, errorView, contentView]) view.hidden = view !== shown;
  }

  // ==================== Drawing ====================

  function errorItem(error, level) {
    const parts = [error.place, 'last ' + momentOf(error.lastAt)];
    if (error.users) parts.push(countText(error.users, 'user', 'users'));
    return message({ title: numberText(error.count) + ' × ' + error.message, text: parts.join(' · '), level, details: error.stackTrace });
  }

  function accountItem(account) {
    const parts = [];
    if (account.lastWrongAt) parts.push('last ' + momentOf(account.lastWrongAt));
    if (account.lockedUntil) parts.push('locked until ' + momentOf(account.lockedUntil));
    return message({ title: account.username + ': ' + countText(account.wrongPasswords, 'wrong password', 'wrong passwords'), text: parts.join(' · '), level: account.lockedUntil ? 'problem' : '' });
  }

  function clientItem(client) {
    const parts = [client.place, client.organization, countText(client.requests, 'request', 'requests'), 'last ' + momentOf(client.lastAt)];
    return message({ title: client.address + ': ' + client.deeds.join(', '), text: parts.filter(Boolean).join(' · ') });
  }

  function dayItem(day) {
    const parts = [];
    if (day.crashes) parts.push(countText(day.crashes, 'error', 'errors'));
    if (day.wrongPasswords) parts.push(countText(day.wrongPasswords, 'wrong password', 'wrong passwords'));
    return message({ title: MaxFormat.shortDate(day.day), text: parts.join(', ') + ' in ' + countText(day.requests, 'request', 'requests') });
  }

  function activeUserItem(user) {
    return message({ title: user.username + ': ' + countText(user.visits, 'visit', 'visits'), text: 'last ' + momentOf(user.lastVisitAt) });
  }

  function signUpItem(signUp) {
    return message({ title: signUp.username, text: signUp.place + ' · ' + momentOf(signUp.createdAt) });
  }

  function draw(report, server) {
    const { totals } = report;
    drawVerdict('status', report, 'Last ' + report.days + ' days, checked');
    drawFacts('status-facts', [
      ['Version', server.version + (server.commit ? ' (' + server.commit + ')' : '')],
      ['Requests', numberText(totals.requests)],
      ['Errors', numberText(totals.crashes)],
      ['Refused Requests', numberText(totals.refusals)],
      ['Wrong Passwords', numberText(totals.wrongPasswords)],
      ['For Unknown Users', numberText(totals.unknownLogins)],
    ]);
    byId('status-users').textContent = numberText(totals.registeredUsers);
    byId('status-users-note').textContent = numberText(totals.activeUsers) + ' active in the last 7 days · ' + numberText(totals.signUps) + ' new in the last ' + report.days + ' days';
    drawList('status-active', report.activeUsers.slice(0, ACTIVE_USERS_SHOWN).map(activeUserItem));
    drawList('status-sign-ups', report.latestSignUps.map(signUpItem));
    drawList('status-errors', report.crashes.map((error) => errorItem(error, 'problem')));
    drawList('status-passwords', report.accounts.map(accountItem));
    drawList('status-clients', report.clients.map(clientItem));
    drawList('status-days', report.eventfulDays.map(dayItem));
    drawList('status-refusals', report.refusals.slice(0, REFUSALS_SHOWN).map((error) => errorItem(error, '')));
  }

  // ==================== Loading ====================

  function messageOf(error) {
    if (error.status === 403) return 'Only an administrator can see this.';
    if (error.status === 404) return 'The server does not have this yet. It needs its next version.';
    return error.message;
  }

  async function load() {
    const question = ++asked;
    loading = true;
    refreshButton.disabled = true;
    refreshButton.textContent = 'Checking…';
    let failure = null;
    try {
      const [activity, server] = await Promise.all([ApiClient.request('GET', '/admin/activity?days=' + days), ApiClient.request('GET', '/')]);
      if (question === asked) draw(MaxStatus.createReport(activity, Date.now()), server);
    } catch (error) {
      if (error.status === 401) return location.replace(SIGN_IN_PAGE);
      if (!(error instanceof ApiClient.ApiError)) throw error;
      failure = error;
    }
    if (question !== asked) return;
    loading = false;
    refreshButton.disabled = false;
    refreshButton.textContent = 'Refresh';
    if (!failure) return showView(contentView);
    byId('status-error-message').textContent = messageOf(failure);
    byId('status-retry').hidden = failure.status === 403;
    showView(errorView);
  }

  // ==================== Events ====================

  refreshButton.addEventListener('click', load);
  byId('status-retry').addEventListener('click', () => {
    showView(loadingView);
    load();
  });
  periodButtons.forEach((button) =>
    button.addEventListener('click', () => {
      days = Number(button.dataset.days);
      periodButtons.forEach((other) => other.setAttribute('aria-pressed', String(other === button)));
      load();
    }),
  );

  return {
    // What was checked before stays: REFRESH checks again.
    open: () => {
      if (!loadingView.hidden && !loading) load();
    },
    refresh: load,
    isBusy: () => loading,
  };
})();
