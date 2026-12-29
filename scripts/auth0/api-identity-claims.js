exports.onExecutePostLogin = async function(event, api) {
  const protocol = event.transaction?.protocol;
  if (
    event.resource_server?.identifier !== 'urn:target-firm:api' ||
    event.client?.client_id !== 'wnhANeyKCqSEBZQKOtcBmW7wP8v24SOk' ||
    !['oidc-basic-profile', 'oauth2-refresh-token'].includes(protocol) ||
    !event.user?.user_id
  ) return;
  const ns = 'https://exoln.com/';
  // Generated from the human role catalog by npm run auth:action-roles.
  const allowed = new Set(["user","subscriber","client","provider","provider_admin","partner","lawyer","provider_manager","analytics","manager","platform","platform_admin","admin","system_admin","support_agent","verifier","finance_admin","compliance_officer"]);
  const roles = event.authorization?.roles ?? [];
  const valid = Array.isArray(roles) && roles.every(r => typeof r === 'string');
  const approved = valid ? roles.filter(r => allowed.has(r)) : [];
  api.accessToken.setCustomClaim(ns + 'roles', [...new Set(approved)]);
  const email = event.user.email;
  if (typeof email === 'string' && email.trim()) {
    api.accessToken.setCustomClaim(ns + 'email', email.trim());
    api.accessToken.setCustomClaim(ns + 'email_verified', event.user.email_verified === true);
  }
};
