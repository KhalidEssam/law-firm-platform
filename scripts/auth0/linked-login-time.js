// Auth0 post-login Action for ordinary API clients. Preserve the time of
// authentication across refreshes. Never substitute the current clock.
exports.onExecutePostLogin = (event, api) => {
  const audience = event.secrets.API_AUDIENCE;
  if (!audience || event.resource_server?.identifier !== audience) return;
  const authentication = new Set([
    'pwd',
    'federated',
    'passkey',
    'sms',
    'email',
  ]);
  const times = (event.authentication?.methods ?? [])
    .filter((method) => authentication.has(method.name))
    .map((method) => Date.parse(method.timestamp))
    .filter(Number.isFinite);
  if (times.length)
    api.accessToken.setCustomClaim(
      'https://exoln.com/login_at',
      Math.floor(Math.max(...times) / 1000),
    );
  // Never treat refresh time, MFA time or the current clock as a new session.
  const session = event.session;
  if (!session?.id || typeof session.created_at !== 'string') return;
  let started = Date.parse(session.created_at);
  const refresh = event.refresh_token;
  if (event.transaction?.protocol === 'oauth2-refresh-token' || refresh) {
    if (
      refresh?.session_id !== session.id ||
      typeof refresh.created_at !== 'string'
    )
      return;
    started = Math.min(started, Date.parse(refresh.created_at));
  }
  if (Number.isFinite(started))
    api.accessToken.setCustomClaim(
      'https://exoln.com/session_started_at',
      Math.floor(started / 1000),
    );
};
