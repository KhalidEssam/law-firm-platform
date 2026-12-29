import 'server-only';
import { adminGrants } from '../admin/access';
import { Auth0Client } from '@auth0/nextjs-auth0/server';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { NextResponse } from 'next/server';
import { cache } from 'react';
import { rights, type Rights } from '../records/contracts';
import { professionalGrants } from '../work/access';
import { supportRights, type SupportRights } from '../support/contracts';
import { capabilities, available } from '../portal/access';
import { loginConfig, hasUserRole, onboardingPath } from './config';

export const loginSettings = loginConfig(process.env);
export const config = loginSettings?.mode === 'api' ? loginSettings : null;
export const identityOnly = loginSettings?.mode === 'identity-only';
function createClient(settings: NonNullable<typeof loginSettings>) {
  const { app, domain, clientId, clientSecret, secret } = settings;
  const issuer = 'https://' + domain + '/';
  const keys = createRemoteJWKSet(new URL('.well-known/jwks.json', issuer), {
    timeoutDuration: 5000,
  });
  return new Auth0Client({
    domain,
    clientId,
    clientSecret,
    secret,
    appBaseUrl: app,
    authorizationParameters:
      settings.mode === 'api'
        ? { audience: settings.audience, scope: 'openid profile email' }
        : { scope: 'openid' },
    signInReturnToPath: '/onboarding',
    session: {
      rolling: false,
      absoluteDuration: 3600,
      cookie: {
        name: identityOnly ? 'target_identity' : 'target_session',
        sameSite: 'lax',
        secure: app.startsWith('https:'),
      },
    },
    transactionCookie: {
      prefix: identityOnly ? 'target_identity_login_' : 'target_login_',
      maxAge: 600,
    },
    httpTimeout: 6000,
    enableTelemetry: false,
    enableAccessTokenEndpoint: false,
    logoutStrategy: 'v2',
    includeIdTokenHintInOIDCLogoutUrl: false,
    async onCallback(error, ctx) {
      if (error)
        return NextResponse.redirect(new URL('/recovery?reason=login', app));
      const service = new URL(
        ctx.returnTo || '/onboarding',
        app,
      ).searchParams.get('service');
      return NextResponse.redirect(new URL(onboardingPath(service), app));
    },
    async beforeSessionSaved(session) {
      if (settings.mode === 'identity-only') {
        // The SDK verifies the transaction and nonce. Keep only an authenticated
        // subject and session expiry. Never forward a userinfo token to Nest.
        if (!session.tokenSet.idToken || !session.user.sub)
          throw new Error('Missing identity');
        const { payload } = await jwtVerify(session.tokenSet.idToken, keys, {
          issuer,
          audience: clientId,
          algorithms: ['RS256'],
          subject: session.user.sub,
          requiredClaims: ['exp', 'sub', 'iat'],
        });
        return {
          user: { sub: session.user.sub },
          internal: session.internal,
          tokenSet: { accessToken: '', expiresAt: payload.exp! },
          formKey: crypto.randomUUID(),
        };
      }
      const { accessToken, expiresAt } = session.tokenSet;
      const { payload } = await jwtVerify(accessToken, keys, {
        issuer,
        audience: settings.audience,
        algorithms: ['RS256'],
        subject: session.user.sub,
        requiredClaims: ['exp', 'sub'],
      });
      if (!payload.exp || !Number.isFinite(expiresAt))
        throw new Error('Invalid access token expiry');
      // Mixed staff roles can receive internal file names with no audience field.
      const roles = payload['https://exoln.com/roles'];
      return {
        user: { sub: session.user.sub },
        internal: session.internal,
        tokenSet: { accessToken, expiresAt: Math.min(payload.exp, expiresAt) },
        formKey: crypto.randomUUID(),
        admin: adminGrants(roles, payload.permissions).length > 0,
        records: rights(roles, payload.permissions),
        work: professionalGrants(roles, payload.permissions),
        support: supportRights(roles, payload.permissions),
        selfService: hasUserRole(payload['https://exoln.com/roles']),
        ownerOnly:
          Array.isArray(roles) &&
          roles.length > 0 &&
          roles.every((r) => ['user', 'client', 'subscriber'].includes(r)),
        portal: capabilities(
          payload['https://exoln.com/roles'],
          payload.permissions,
        ),
      };
    },
  });
}

export const auth = loginSettings ? createClient(loginSettings) : null;
export const loginSession = cache(async () => {
  if (!identityOnly) return session();
  try {
    const value = await auth?.getSession();
    if (
      !value?.user.sub ||
      typeof value.formKey !== 'string' ||
      !Number.isFinite(value.tokenSet.expiresAt)
    )
      return null;
    return {
      formKey: value.formKey,
      expired: value.tokenSet.expiresAt * 1000 <= Date.now(),
    };
  } catch {
    return null;
  }
});
export const session = cache(async () => {
  if (!config) return null;
  try {
    const value = await auth?.getSession();
    if (
      !value ||
      typeof value.formKey !== 'string' ||
      !value.tokenSet.accessToken
    )
      return null;
    return {
      ...value,
      selfService: value.selfService === true,
      records: (value.records as Rights | undefined) ?? rights([], []),
      portal: available(value.portal),
      admin: value.admin === true,
      work: available(value.work),
      support:
        (value.support as SupportRights | undefined) ?? supportRights([], []),
      ownerOnly: value.ownerOnly === true,
      challenge: value.challenge,
      formKey: value.formKey,
      expired: !(value.tokenSet.expiresAt * 1000 > Date.now()),
    };
  } catch {
    return null;
  }
});
export const mobileEnabled = process.env.MOBILE_VERIFICATION_ENABLED === 'true';
export const settingsEnabled = process.env.LOGIN_METHODS_ENABLED === 'true';
