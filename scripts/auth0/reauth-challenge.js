// Auth0 post-login Action 1. Install only for the dedicated reauthentication client.
exports.onExecutePostLogin = (event, api) => {
  if (
    !event.secrets.REAUTH_CLIENT_ID ||
    event.client.client_id !== event.secrets.REAUTH_CLIENT_ID
  )
    return;
  api.authentication.challengeWithAny([
    { type: 'webauthn-platform' },
    { type: 'webauthn-roaming' },
    { type: 'otp' },
  ]);
};
