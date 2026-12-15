/* ===== LibertyFinance API client =====
 *
 * Talks to the LibertyFinance API (repository LibertyFinanceApi). The session is
 * an HttpOnly cookie set by the API: every call sends credentials, and no token or
 * password is ever kept in JavaScript or in storage.
 *
 * Which API a page talks to depends on where the page is served from:
 *   - localhost / 127.0.0.1  -> the API running locally (dotnet run, port 5234)
 *   - the API's own address  -> same origin
 *   - anywhere else          -> the live API
 */

const ApiClient = (() => {
  const LIVE_API_URL = 'https://libertyfinance.runasp.net';
  const LOCAL_API_PORT = 5234;
  const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1']);

  function resolveBaseUrl(pageLocation) {
    if (pageLocation.origin === LIVE_API_URL) return '';
    if (LOCAL_HOSTS.has(pageLocation.hostname)) return 'http://' + pageLocation.hostname + ':' + LOCAL_API_PORT;
    return LIVE_API_URL;
  }

  const baseUrl = resolveBaseUrl(location);

  // A failed call. `fieldErrors` maps a field name (name, email, username,
  // password) to its first validation message, when the API sent some.
  class ApiError extends Error {
    constructor(message, status, fieldErrors) {
      super(message);
      this.name = 'ApiError';
      this.status = status;
      this.fieldErrors = fieldErrors || {};
    }
  }

  function errorFromResponse(status, payload) {
    const fieldErrors = {};
    if (payload && payload.errors && typeof payload.errors === 'object') {
      for (const [field, messages] of Object.entries(payload.errors)) {
        if (Array.isArray(messages) && messages.length) fieldErrors[field.toLowerCase()] = String(messages[0]);
      }
    }

    let message = payload && typeof payload.error === 'string' ? payload.error : '';
    if (!message) {
      if (status === 400) message = 'Please check the highlighted fields.';
      else if (status === 401) message = 'Please sign in.';
      else if (status === 429) message = 'Too many attempts. Wait a minute and try again.';
      else message = 'The server had a problem (' + status + '). Try again later.';
    }
    return new ApiError(message, status, fieldErrors);
  }

  async function request(method, path, body) {
    const options = { method, credentials: 'include', headers: { Accept: 'application/json' } };
    if (body !== undefined) {
      options.headers['Content-Type'] = 'application/json';
      options.body = JSON.stringify(body);
    }

    let response;
    try {
      response = await fetch(baseUrl + path, options);
    } catch (networkError) {
      throw new ApiError('Cannot reach the server. Check your connection and try again.', 0);
    }

    let payload = null;
    const contentType = response.headers.get('Content-Type') || '';
    if (contentType.includes('json')) {
      try {
        payload = await response.json();
      } catch (parseError) {
        payload = null;
      }
    }

    if (!response.ok) throw errorFromResponse(response.status, payload);
    return payload;
  }

  // The signed-in user, or null when there is no session.
  async function currentUser() {
    try {
      return await request('GET', '/auth/me');
    } catch (error) {
      if (error.status === 401) return null;
      throw error;
    }
  }

  return {
    baseUrl,
    resolveBaseUrl,
    ApiError,
    currentUser,
    login: (login, password) => request('POST', '/auth/login', { login, password }),
    register: (details) =>
      request('POST', '/auth/register', {
        name: details.name,
        email: details.email,
        username: details.username,
        password: details.password,
      }),
    logout: () => request('POST', '/auth/logout'),
  };
})();
