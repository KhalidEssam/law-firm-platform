import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { IdentitySessionRevoker } from '../../../core/application/auth/ports/identity-challenge.port';

@Injectable()
export class Auth0SessionRevoker extends IdentitySessionRevoker {
  private configuration(issuer: string) {
    const domain = process.env.AUTH0_DOMAIN?.trim().replace(/\/+$/, '');
    const clientId = process.env.AUTH0_RELINK_CLIENT_ID?.trim();
    const secret = process.env.AUTH0_RELINK_CLIENT_SECRET?.trim();
    const audience = process.env.AUTH0_MANAGEMENT_AUDIENCE?.trim();
    if (
      !domain ||
      !issuer.startsWith('https://') ||
      issuer !== domain + '/' ||
      !URL.canParse(issuer) ||
      new URL(issuer).origin + '/' !== issuer ||
      audience !== issuer + 'api/v2/' ||
      !clientId ||
      !secret ||
      clientId === process.env.AUTH0_CLIENT_ID?.trim() ||
      clientId === process.env.AUTH0_REAUTH_CLIENT_ID?.trim()
    ) {
      throw new ServiceUnavailableException('Login restoration is unavailable');
    }
    return { clientId, secret, audience };
  }

  assertConfigured(issuer: string) {
    this.configuration(issuer);
  }

  async revoke(issuer: string, subject: string) {
    const { clientId, secret, audience } = this.configuration(issuer);
    const options = {
      redirect: 'error',
      signal: AbortSignal.timeout(15000),
    } as const;
    const token = await fetch(issuer + 'oauth/token', {
      ...options,
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        grant_type: 'client_credentials',
        client_id: clientId,
        client_secret: secret,
        audience,
        scope: 'delete:sessions delete:refresh_tokens',
      }),
    });
    if (!token.ok) throw new Error('Management authentication failed');
    const data = (await token.json()) as { access_token?: unknown };
    if (typeof data?.access_token !== 'string' || !data.access_token.trim())
      throw new Error('Management authentication failed');

    const base = issuer + 'api/v2/users/' + encodeURIComponent(subject) + '/';
    for (const resource of ['sessions', 'refresh-tokens']) {
      const result = await fetch(base + resource, {
        ...options,
        method: 'DELETE',
        headers: { Authorization: 'Bearer ' + data.access_token },
      });
      if (!result.ok) throw new Error('Session revocation failed');
    }
  }
}
