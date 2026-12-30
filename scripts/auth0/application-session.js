// SESSION-01 staging Post Login draft. Bind after any required MFA challenge.
// SESSION_CLIENT_ID is the dedicated confidential application's public ID.
exports.onExecutePostLogin = (event, api) => {
  const client = event.secrets?.SESSION_CLIENT_ID;
  if (
    event.tenant?.id !== 'target-firm-staging' ||
    !client ||
    event.client?.client_id !== client ||
    event.resource_server?.identifier !== 'urn:target-firm:api' ||
    event.transaction?.protocol !== 'oidc-basic-profile' ||
    !event.user?.user_id
  )
    return;

  const ns = 'https://exoln.com/';
  const roles = event.authorization?.roles;
  // NestJS intersects canonical human roles with active local grants.
  if (Array.isArray(roles) && roles.every((role) => typeof role === 'string'))
    api.accessToken.setCustomClaim(ns + 'roles', [...new Set(roles)]);
  if (
    event.user.email_verified === true &&
    typeof event.user.email === 'string'
  ) {
    api.accessToken.setCustomClaim(ns + 'email', event.user.email);
    api.accessToken.setCustomClaim(ns + 'email_verified', true);
  }
  const approved = new Set(['webauthn-platform', 'webauthn-roaming', 'otp']);
  const methods = event.authentication?.methods;
  if (!Array.isArray(methods)) return;
  const times = methods
    .filter(
      (m) =>
        m?.name === 'mfa' &&
        approved.has(m.type) &&
        typeof m.timestamp === 'string',
    )
    .map((m) => Date.parse(m.timestamp))
    .filter(Number.isFinite);
  const last = Math.max(...times);
  if (last > 0 && last <= Date.now())
    api.idToken.setCustomClaim(ns + 'mfa_at', Math.floor(last / 1000));
};
