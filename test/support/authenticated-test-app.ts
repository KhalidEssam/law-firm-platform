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

export async function startApp(db: PrismaClient) {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', {
    modulusLength: 2048,
  });
  const kid = randomUUID();
  const issuer = createServer((req, res) => {
    if (req.url !== '/.well-known/jwks.json') {
      res.writeHead(404).end();
      return;
    }
    res.setHeader('Content-Type', 'application/json');
    res.end(
      JSON.stringify({
        keys: [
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
    AUTH0_DOMAIN: domain,
    AUTH0_AUDIENCE: audience,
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
  ) =>
    'Bearer ' +
    jwt.sign({
      sub,
      'https://exoln.com/roles': roles,
      permissions,
      'https://exoln.com/login_at': Math.floor(Date.now() / 1000) - 5,
      ...extra,
    });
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
    const module = await Test.createTestingModule({ imports: [AppModule] })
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
      .useValue({})
      .compile();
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
      evidence,
      paymob,
      refunds,
      events,
      effects,
      sender,
      storage,
      matches,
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
