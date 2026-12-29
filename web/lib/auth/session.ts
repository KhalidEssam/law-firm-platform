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
import { authConfig, hasUserRole, onboardingPath } from './config';

export const config = authConfig(process.env);
function createClient(settings: NonNullable<typeof config>) {
  const { app, domain, audience, clientId, clientSecret, secret } = settings;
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
    authorizationParameters: { audience, scope: 'openid profile email' },
    signInReturnToPath: '/onboarding',
    session: {
      rolling: false,
      absoluteDuration: 3600,
      cookie: { name: 'target_session', sameSite: 'lax' },
    },
    transactionCookie: { prefix: 'target_login_', maxAge: 600 },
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
      const { accessToken, expiresAt } = session.tokenSet;
      const { payload } = await jwtVerify(accessToken, keys, {
        issuer,
        audience,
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

export const auth = config ? createClient(config) : null;
export const session = cache(async () => {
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
