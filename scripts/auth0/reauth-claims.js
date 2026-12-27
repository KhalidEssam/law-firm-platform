// Auth0 post-login Action 2. Run after the MFA challenge has completed.
exports.onExecutePostLogin = (event, api) => {
  if (
    !event.secrets.REAUTH_CLIENT_ID ||
    event.client.client_id !== event.secrets.REAUTH_CLIENT_ID
  )
    return;
  const allowed = new Set(['webauthn-platform', 'webauthn-roaming', 'otp']);
  const times = (event.authentication?.methods ?? [])
    .filter((method) => method.name === 'mfa' && allowed.has(method.type))
    .map((method) => Date.parse(method.timestamp))
    .filter(Number.isFinite);
  const latest = Math.max(...times);
  if (!Number.isFinite(latest) || !event.connection?.name) {
    api.access.deny('Fresh MFA is required.');
    return;
  }
  // Use the actual authentication event time, never the token issuance time.
  api.idToken.setCustomClaim(
    'https://exoln.com/mfa_at',
    Math.floor(latest / 1000),
  );
  api.idToken.setCustomClaim(
    'https://exoln.com/connection',
    event.connection.name,
  );
};
