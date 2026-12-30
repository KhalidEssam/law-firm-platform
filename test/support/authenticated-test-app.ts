import { Auth0Service } from '../../src/infrastructure/persistence/auth0/auth0.service';
import {
  SESSION_CONFIG,
  type SessionConfig,
} from '../../src/auth/sessions/session.config';
import { SessionOidc } from '../../src/auth/sessions/session-oidc';
import {
  IdentityProofVerifier,
  IdentitySessionRevoker,
} from '../../src/core/application/auth/ports/identity-challenge.port';
import { TestRefunds } from './refund-fixtures';
import { REFUND_GATEWAY } from '../../src/core/application/billing/refunds/refund-policy';
import { MEMBERSHIP_EVENTS } from '../../src/core/application/membership/entitlements/membership-entitlement.worker';
import { TestPaymob } from './test-paymob';
import { GATEWAY, DISPATCH } from '../../src/core/domain/payments/gateway';
import { FinancialEvidencePolicy } from '../../src/core/application/auth/financial-evidence.policy';
import { createServer } from 'node:http';
import { generateKeyPairSync, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { Test } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import { SchedulerRegistry } from '@nestjs/schedule';
import type { PrismaClient } from '@prisma/client';
import { PrismaService } from '../../src/prisma/prisma.service';
import { AppModule } from '../../src/app.module';
import { configureHttp } from '../../src/configure-http';
import { NotificationSender } from '../../src/core/application/notification/interfaces/notification-sender.interface';
import { EmailNotificationSender } from '../../src/core/application/notification/email-notification.sender';
import {
  CLOUDINARY_PROVIDER,
  S3_PROVIDER,
  DocumentStorageService,
} from '../../src/core/application/document/services/storage';
import type { Request, Response, NextFunction } from 'express';

export async function startApp(
  db: PrismaClient,
  staging?: { domain: string; clientId: string },
  sessionFixture?: { config: SessionConfig; oidc: SessionOidc },
) {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', {
    modulusLength: 2048,
  });
  const kid = randomUUID();
  const next = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const nextKid = randomUUID();
  let rotated = false;
  const issuer = createServer((req, res) => {
    if (req.url !== '/.well-known/jwks.json') {
      res.writeHead(404).end();
      return;
    }
    res.setHeader('Content-Type', 'application/json');
    res.end(
      JSON.stringify({
        keys: [
          ...(rotated
            ? [
                {
                  ...next.publicKey.export({ format: 'jwk' }),
                  kid: nextKid,
                  use: 'sig',
                  alg: 'RS256',
                },
              ]
            : []),
          {
            ...publicKey.export({ format: 'jwk' }),
            kid,
            use: 'sig',
            alg: 'RS256',
          },
        ],
      }),
    );
  });
  issuer.listen(0, '127.0.0.1');
  await once(issuer, 'listening');
  const domain = 'http://127.0.0.1:' + (issuer.address() as AddressInfo).port;
  const audience = 'local-ownership';
  Object.assign(process.env, {
    AUTH0_ROLE_WRITES_ENABLED: 'false',
    AUTH0_DOMAIN: staging?.domain ?? domain,
    AUTH0_AUDIENCE: staging ? 'urn:target-firm:api' : audience,
    AUTH0_ALLOWED_CLIENT_IDS: staging?.clientId ?? 'web',
    AUTH0_SERVICE_CLIENT_IDS: staging ? '' : 'worker',
    AUTH0_MANAGEMENT_AUDIENCE: '',
    AUTH0_CLIENT_ID: 'local',
    AUTH0_CLIENT_SECRET: 'fixture',
    LOG_LEVEL: 'silent',
    NODE_ENV: 'test',
  });
  const jwt = new JwtService({
    privateKey,
    signOptions: {
      algorithm: 'RS256',
      keyid: kid,
      expiresIn: '30m',
      audience,
      issuer: domain + '/',
    },
  });
  const sign = (
    sub: string,
    roles: string[],
    permissions: string[],
    extra: Record<string, unknown> = {},
    options: { issuer?: string; audience?: string; expiresIn?: number } = {},
  ) =>
    'Bearer ' +
    jwt.sign(
      {
        sub,
        ...(sub === 'worker@clients'
          ? { azp: 'worker', gty: 'client-credentials' }
          : { azp: 'web', 'https://exoln.com/roles': roles }),
        scope: ['openid', ...permissions].join(' '),
        permissions,
        'https://exoln.com/login_at': Math.floor(Date.now() / 1000) - 5,
        ...extra,
      },
      options,
    );
  const effects: { name: string; payload: unknown }[] = [];
  const sender = {
    fail: false,
    async send(_message: unknown, recipient: string) {
      effects.push({ name: 'email', payload: recipient });
      if (this.fail) throw new Error('Simulated transport failure');
    },
  };
  const storage = {
    tamper: false,
    inspectFailure: false,
    observedAsset: undefined as string | undefined,
    inspect: async () => {
      if (storage.inspectFailure) throw new Error('Provider unavailable');
      return { storageVersion: '1', assetId: storage.observedAsset };
    },
    fail: false,
    async openPrivate() {
      effects.push({ name: 'open-private', payload: null });
      if (storage.fail) throw new Error('sensitive storage detail');
      return (await import('node:stream')).Readable.from([
        Buffer.from(storage.tamper ? 'changed' : 'fixture'),
      ]);
    },
    getStatus: () => ({ s3: { configured: false } }),
    delete: async () => {
      effects.push({ name: 'storage-delete', payload: null });
      return false;
    },
    hasAvailableProvider: () => true,
    upload: async ({ objectKey }: { objectKey: string }) => {
      effects.push({ name: 'upload', payload: null });
      return {
        success: true,
        provider: 'cloudinary',
        deliveryMode: 'authenticated',
        resourceType: 'raw',
        storageVersion: '1',
        fileUrl: 'https://files.invalid/' + randomUUID(),
        publicId: objectKey,
        assetId: randomUUID(),
      };
    },
  };
  const production = new FinancialEvidencePolicy();
  const evidence = {
    simulate: false,
    requireSettlement() {
      if (!this.simulate) production.requireSettlement();
    },
    requireEntitlement(price: number) {
      if (!this.simulate) production.requireEntitlement(price);
    },
  };
  try {
    const events = {
      offline: false,
      delivered: new Set<string>(),
      async deliver(id: string) {
        if (this.offline) throw new Error('offline');
        this.delivered.add(id);
      },
    };
    const paymob = new TestPaymob();
    const refunds = new TestRefunds(paymob.gateway);
    const otp = new Map<string, string>();
    const identitySubject = 'google-oauth2|fixture-identity';
    const builder = Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(MEMBERSHIP_EVENTS)
      .useValue(events)
      .overrideProvider(REFUND_GATEWAY)
      .useValue(refunds)
      .overrideProvider(GATEWAY)
      .useValue(paymob.gateway)
      .overrideProvider(DISPATCH)
      .useValue(paymob)
      .overrideProvider(FinancialEvidencePolicy)
      .useValue(evidence)
      .overrideProvider(PrismaService)
      .useValue(db)
      .overrideProvider(EmailNotificationSender)
      .useValue(sender)
      .overrideProvider(NotificationSender)
      .useValue(sender)
      .overrideProvider(CLOUDINARY_PROVIDER)
      .useValue({})
      .overrideProvider(S3_PROVIDER)
      .useValue({})
      .overrideProvider(DocumentStorageService)
      .useValue(storage)
      .overrideProvider('IWhatsAppService')
      .useValue({
        sendOtp: async (phone: string, code: string) => {
          otp.set(phone, code);
          return true;
        },
      })
      .overrideProvider(Auth0Service)
      .useValue({
        getUserRoles: async () => [{ id: 'rol_local', name: 'user' }],
        getRoleByName: async () => null,
      })
      .overrideProvider(IdentityProofVerifier)
      .useValue({
        authorize: async (
          _issuer: string,
          provider: string,
          state: string,
        ) => ({
          authorizationUrl: 'https://fixture.invalid/?state=' + state,
          connection: provider,
        }),
        verify: async () => new Date(),
        verifyCandidate: async () => ({
          subject: identitySubject,
          hint: 'fixture',
          verifiedAt: new Date(),
        }),
      });
    if (sessionFixture) {
      builder
        .overrideProvider(SESSION_CONFIG)
        .useValue(sessionFixture.config)
        .overrideProvider(SessionOidc)
        .useValue(sessionFixture.oidc);
    } else
      builder.overrideProvider(IdentitySessionRevoker).useValue({
        assertConfigured: () => undefined,
        revoke: async () => undefined,
      });
    const module = await builder.compile();
    const app = module.createNestApplication({ rawBody: true, logger: false });
    configureHttp(app);
    // Record the matched Express template. A literal shadowed by :id must not count.
    app.use((req: Request, res: Response, next: NextFunction) => {
      res.on('finish', () => {
        const path = req.route?.path as string | undefined;
        if (path)
          matches.push({
            route: req.method + ' ' + path,
            status: res.statusCode,
          });
      });
      next();
    });
    const matches: { route: string; status: number }[] = [];
    await app.init();
    const jobs = app.get(SchedulerRegistry);
    for (const name of jobs.getCronJobs().keys()) jobs.deleteCronJob(name);
    return {
      app,
      sign,
      rotate(sub: string) {
        rotated = true;
        return (
          'Bearer ' +
          new JwtService({ privateKey: next.privateKey }).sign(
            {
              sub,
              azp: 'web',
              scope: 'openid',
              'https://exoln.com/roles': ['user'],
            },
            {
              algorithm: 'RS256',
              keyid: nextKid,
              expiresIn: '5m',
              audience,
              issuer: domain + '/',
            },
          )
        );
      },
      evidence,
      paymob,
      refunds,
      events,
      effects,
      sender,
      storage,
      matches,
      otp,
      identitySubject,
      close: async () => {
        try {
          await app.close();
        } finally {
          issuer.close();
        }
      },
    };
  } catch (error) {
    issuer.close();
    throw error;
  }
}
export type Harness = Awaited<ReturnType<typeof startApp>>;
