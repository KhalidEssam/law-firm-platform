exports.onExecutePostLogin = async function(event, api) {
  const protocol = event.transaction?.protocol;
  if (
    event.resource_server?.identifier !== 'urn:target-firm:api' ||
    event.client?.client_id !== 'wnhANeyKCqSEBZQKOtcBmW7wP8v24SOk' ||
    !['oidc-basic-profile', 'oauth2-refresh-token'].includes(protocol) ||
    !event.user?.user_id
  ) return;
  const ns = 'https://exoln.com/';
  // Accept UTC authentication evidence only. The clock is never a fallback.
  function seconds(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d{1,3})?Z$/.test(value)) return 0;
    const ms = Date.parse(value);
    if (!(ms > 0 && ms <= Date.now())) return 0;
    if (new Date(ms).toISOString().slice(0, 19) !== value.slice(0, 19)) return 0;
    return Math.floor(ms / 1000);
  }
  const session = event.session;
  const refresh = event.refresh_token;
  let start = seconds(session?.created_at);
  if (typeof session?.id !== 'string' || !session.id.trim()) start = 0;
  if (protocol === 'oauth2-refresh-token' || refresh) {
    if (!start || refresh?.session_id !== session.id) return;
    start = Math.min(start, seconds(refresh.created_at));
    if (!start) return;
  }
  const primary = ['pwd', 'federated', 'passkey', 'sms', 'email'];
  const methods = event.authentication?.methods;
  let login = 0;
  if (Array.isArray(methods)) {
    for (const method of methods) {
      if (primary.includes(method?.name)) login = Math.max(login, seconds(method.timestamp));
    }
  }
  if (login) api.accessToken.setCustomClaim(ns + 'login_at', login);
  if (start) api.accessToken.setCustomClaim(ns + 'session_started_at', start);
};
