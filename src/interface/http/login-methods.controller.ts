import { auth0Config } from '../../config/auth0';
import {
  Controller,
  Get,
  Header,
  NotFoundException,
  Res,
  ServiceUnavailableException,
  StreamableFile,
} from '@nestjs/common';
import { AuthProvider } from '@prisma/client';
import type { Response } from 'express';
import { createReadStream } from 'node:fs';
import { join } from 'node:path';
import { Public } from '../../auth/decorators/public.decorator';
import { getProviderDisplayName } from '../../core/application/use-cases/user-identities.use-case';
import { IdentitySessionRevoker } from '../../core/application/auth/ports/identity-challenge.port';
import { sessionMode } from '../../auth/sessions/session.config';

function publicSettings() {
  const clientId = process.env.AUTH0_SETTINGS_CLIENT_ID?.trim();
  if (!clientId) throw new NotFoundException();
  const { domain, audience, humans } = auth0Config();
  const callback = process.env.AUTH0_REAUTH_CALLBACK_URL?.trim();
  const reauth = process.env.AUTH0_REAUTH_CLIENT_ID?.trim();
  const unavailable = new ServiceUnavailableException(
    'Login settings are unavailable',
  );
  if (
    !humans.includes(clientId) ||
    !domain ||
    !URL.canParse(domain) ||
    !domain.startsWith('https://') ||
    new URL(domain).origin !== domain ||
    !audience ||
    !callback ||
    !URL.canParse(callback) ||
    !callback.startsWith('https://') ||
    callback !== new URL(callback).origin + '/auth/identity/callback' ||
    !reauth ||
    !process.env.AUTH0_REAUTH_CLIENT_SECRET?.trim() ||
    reauth === process.env.AUTH0_CLIENT_ID?.trim() ||
    [
      reauth,
      process.env.AUTH0_CLIENT_ID?.trim(),
      process.env.AUTH0_RELINK_CLIENT_ID?.trim(),
    ].includes(clientId)
  )
    throw unavailable;
  let allowed: Record<string, unknown>;
  try {
    allowed = JSON.parse(
      process.env.AUTH0_REAUTH_CONNECTIONS ?? '{}',
    ) as Record<string, unknown>;
  } catch {
    throw unavailable;
  }
  const providers = Object.values(AuthProvider)
    .filter((key) => {
      const connection = allowed?.[key];
      return typeof connection === 'string' && connection.trim();
    })
    .map((id) => ({ id, label: getProviderDisplayName(id) }));
  if (!providers.length) throw unavailable;
  return {
    clientId,
    domain,
    audience,
    origin: new URL(callback).origin,
    providers,
  };
}

// This public shell has no account state. All data and changes go through the
// existing bearer-authenticated API. No arbitrary asset paths or return URLs.
@Public()
@Controller('account/login-methods')
export class LoginMethodsController {
  constructor(private readonly revoker: IdentitySessionRevoker) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  @Header('Referrer-Policy', 'no-referrer')
  @Header('Cross-Origin-Opener-Policy', 'same-origin-allow-popups')
  @Header('X-Frame-Options', 'DENY')
  page(@Res({ passthrough: true }) res: Response) {
    const { domain } = publicSettings();
    res.setHeader(
      'Content-Security-Policy',
      [
        "default-src 'none'",
        "base-uri 'none'",
        "frame-ancestors 'none'",
        "script-src 'self'",
        "style-src 'self'",
        "connect-src 'self' " + domain,
        "form-action 'none'",
      ].join('; '),
    );
    return this.asset('index.html', 'text/html');
  }

  @Get('config')
  @Header('Cache-Control', 'no-store')
  config() {
    const settings = publicSettings();
    let relink = true;
    try {
      this.revoker.assertConfigured(settings.domain + '/');
    } catch (error) {
      if (!(error instanceof ServiceUnavailableException)) throw error;
      relink = false;
    }
    return {
      ...settings,
      relink,
      ...(sessionMode ? { sessionScope: 'target_firm' } : {}),
    };
  }

  @Get('client.js')
  client() {
    return this.asset('client.js', 'text/javascript');
  }

  @Get('styles.css')
  styles() {
    return this.asset('styles.css', 'text/css');
  }

  @Get('auth0.js')
  sdk() {
    publicSettings();
    const path = require.resolve(
      '@auth0/auth0-spa-js/dist/auth0-spa-js.production.esm.js',
    );
    return new StreamableFile(createReadStream(path), {
      type: 'text/javascript',
    });
  }

  private asset(name: string, type: string) {
    publicSettings();
    return new StreamableFile(
      createReadStream(join(__dirname, 'login-methods', name)),
      { type: type + '; charset=utf-8' },
    );
  }
}
