import { FinancialEvidencePolicy } from '../src/core/application/auth/financial-evidence.policy';
import assert from 'node:assert/strict';
import { test, before, after } from 'node:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Client } from 'pg';
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import request from 'supertest';
import { Test } from '@nestjs/testing';
import { Reflector } from '@nestjs/core';
import {
  INestApplication,
  UnauthorizedException,
  ValidationPipe,
} from '@nestjs/common';
import { temporaryPostgres } from './support/temporary-postgres';
import { BillingModule } from '../src/infrastructure/modules/billing.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { RolesGuard } from '../src/auth/roles.guard';
import { PermissionsGuard } from '../src/auth/permissions.guard';
import { IS_PUBLIC_KEY } from '../src/auth/decorators/public.decorator';
import { randomUUID } from 'node:crypto';
import { TestRefunds, fixtureSettlement } from './support/refund-fixtures';
import { REFUND_GATEWAY } from '../src/core/application/billing/refunds/refund-policy';
import { RefundWorker } from '../src/core/application/billing/refunds/refund.worker';
const refunds = new TestRefunds();
import type { AuthorizationActor } from '../src/core/application/auth/authorization-actor';

let cluster: Awaited<ReturnType<typeof temporaryPostgres>>;
let prisma: PrismaClient;
let app: INestApplication;
const actors: Record<string, AuthorizationActor> = {
  owner: {
    userId: 'owner',
    roles: ['user'],
    status: 'active',
    permissions: [],
  },
  other: {
    userId: 'other',
    roles: ['partner'],
    status: 'active',
    permissions: [
      'read:invoices',
      'read:transactions',
      'read:disputes',
      'read:refunds',
    ],
  },
  processor: {
    userId: 'processor',
    roles: ['platform'],
    status: 'active',
    permissions: ['process:refunds'],
  },
  limited: {
    userId: 'limited',
    roles: ['platform'],
    status: 'active',
    permissions: [],
  },
  staff: {
    userId: 'staff',
    roles: ['platform'],
    status: 'active',
    permissions: [
      'create:invoices',
      'read:invoices',
      'update:invoices',
      'settle:invoices',
      'settle:transactions',
      'refund:transactions',
      'approve:refunds',
      'process:refunds',
      'create:transactions',
      'read:transactions',
      'update:transactions',
      'read:refunds',
      'update:refunds',
      'read:disputes',
      'update:disputes',
    ],
  },
};
async function http(
  actor: string,
  method: 'get' | 'post' | 'patch',
  path: string,
  status: number,
  data?: object,
) {
  const req = request(app.getHttpServer())
    [method]('/billing/' + path)
    .set('x-test-user', actor);
  if (path === 'refunds' && method === 'post')
    data = { requestKey: randomUUID(), ...data };
  const response = await (data ? req.send(data) : req);
  assert.equal(
    response.status,
    status,
    actor + ' ' + method + ' ' + path + ': ' + JSON.stringify(response.body),
  );
  return response.body;
}
const get = (as: string, path: string, status = 200) =>
  http(as, 'get', path, status);
const post = (as: string, path: string, data: object, status = 201) =>
  http(as, 'post', path, status, data);
const patch = (as: string, path: string, data: object = {}, status = 200) =>
  http(as, 'patch', path, status, data);

before(async () => {
  process.env.NODE_ENV = 'test';
  // Even an unusable application connection must have no effect on these tests.
  process.env.DATABASE_URL = 'postgresql://unavailable@127.0.0.1:1/forbidden';
  cluster = await temporaryPostgres();
  const connection = new Client(cluster.config);
  await connection.connect();
  try {
    const root = join(__dirname, '../prisma/migrations');
    for (const name of readdirSync(root)
      .filter((name) => /^\d/.test(name))
      .sort()) {
      await connection.query(
        readFileSync(join(root, name, 'migration.sql'), 'utf8'),
      );
    }
  } finally {
    await connection.end();
  }
  prisma = new PrismaClient({ adapter: new PrismaPg(cluster.config) });
  const module = await Test.createTestingModule({ imports: [BillingModule] })
    .overrideProvider(REFUND_GATEWAY)
    .useValue(refunds)
    .overrideProvider(FinancialEvidencePolicy)
    .useValue({ requireSettlement: () => undefined })
    .overrideProvider(PrismaService)
    .useValue(prisma)
    .compile();
  app = module.createNestApplication();
  const reflector = new Reflector();
  // Only upstream identity verification is stubbed. Use production authorization and validation.
  app.useGlobalGuards(
    {
      canActivate(ctx) {
        if (
          reflector.getAllAndOverride(IS_PUBLIC_KEY, [
            ctx.getHandler(),
            ctx.getClass(),
          ])
        )
          return true;
        const req = ctx.switchToHttp().getRequest();
        const actor = actors[req.headers['x-test-user']];
        if (!actor) throw new UnauthorizedException();
        req.user = actor;
        return true;
      },
    },
    new RolesGuard(reflector),
    new PermissionsGuard(reflector),
  );
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: { enableImplicitConversion: true },
    }),
  );
  await app.init();
  const tier = await prisma.membershipTier.create({
    data: { name: 'test', price: 50 },
  });
  for (const id of Object.keys(actors)) {
    await prisma.user.create({
      data: {
        id,
        profileStatus: 'active',
        username: id,
        email: id + '@example.test',
      },
    });
    await prisma.membership.create({
      data: { id: 'm-' + id, userId: id, tierId: tier.id },
    });
    await prisma.paymentMethod.create({
      data: {
        id: 'card-' + id,
        userId: id,
        type: 'mada',
        isActive: true,
        details: { isVerified: true },
      },
    });
    await prisma.serviceRequest.create({
      data: {
        id: 'service-' + id,
        subscriberId: id,
        requestNumber: id,
        serviceType: 'test',
        description: 'test',
      },
    });
    await prisma.transactionLog.create({
      data: {
        id: 'paid-' + id,
        userId: id,
        type: 'service_payment',
        reference: 'service-' + id,
        amount: 35,
        status: 'paid',
      },
    });
    await prisma.membershipInvoice.create({
      data: {
        id: 'inv-' + id,
        membershipId: 'm-' + id,
        invoiceNumber: 'n-' + id,
        amount: 25,
        dueDate: new Date(),
        status: 'paid',
      },
    });
    await prisma.membershipPayment.create({
      data: {
        id: 'payment-' + id,
        invoiceId: 'inv-' + id,
        provider: 'test',
        amount: 25,
        status: 'paid',
      },
    });
  }
});
after(async () => {
  try {
    await app?.close();
    await prisma?.$disconnect();
  } finally {
    cluster?.close();
  }
});

test('invoice issuance requires authentication, staff role, permission and real membership', async () => {
  const data = { membershipId: 'm-owner', amount: 42, dueDate: '2030-01-01' };
  await post('anonymous', 'invoices', data, 401);
  await post('owner', 'invoices', data, 403);
  await post('limited', 'invoices', data, 403);
  await post('staff', 'invoices', { ...data, membershipId: 'absent' }, 404);
  const { invoice } = await post('staff', 'invoices', data);
  assert.equal(typeof invoice.isOverdue, 'boolean');
  assert.equal(
    await prisma.membershipInvoice.count({ where: { amount: 42 } }),
    1,
  );
  assert.equal(
    await prisma.auditLog.count({
      where: {
        action: 'billing.invoice.create',
        entityId: invoice.id,
        userId: 'staff',
      },
    }),
    1,
  );
  for (const path of [
    'invoices/' + invoice.id,
    'invoices/number/' + invoice.invoiceNumber,
    'invoices/membership/m-owner',
    'invoices/membership/m-owner/unpaid',
  ]) {
    await get('owner', path);
    await get('other', path, 404);
    await get('limited', path, 404);
    await get('staff', path);
  }
  const unpaid = await get('owner', 'invoices/membership/m-owner/unpaid');
  assert.equal(unpaid.totalUnpaid, 42);
  assert.equal(unpaid.invoices.length, 1);
  await patch('owner', 'invoices/' + invoice.id + '/paid', {}, 403);
  assert.equal(
    (await patch('staff', 'invoices/' + invoice.id + '/paid')).invoice.status,
    'paid',
  );
  await patch('staff', 'invoices/' + invoice.id + '/paid', {}, 409);
});

test('customer transactions derive the owner and verify service and payment method references', async () => {
  const amount = 20;
  for (const [path, key, ref] of [
    ['transactions/wallet-topup', 'paymentMethodId', 'card-'],
    ['transactions/service-payment', 'serviceRequestId', 'service-'],
  ]) {
    await post('owner', path, { amount }, 400);
    await post('owner', path, { amount, [key]: ref + 'other' }, 404);
    await post(
      'owner',
      path,
      { amount, [key]: ref + 'owner', userId: 'other' },
      404,
    );
    if (key === 'paymentMethodId') {
      await post('owner', path, { amount, [key]: ref + 'owner' }, 404);
      continue;
    }
    const { transaction } = await post('owner', path, {
      amount,
      [key]: ref + 'owner',
      metadata: { membershipId: 'invalid' },
    });
    assert.equal(transaction.userId, 'owner');
    assert.equal(transaction.metadata.membershipId, undefined);
    assert.equal(typeof transaction.isCredit, 'boolean');
    await get('other', 'transactions/' + transaction.id, 404);
    await get('owner', 'transactions/' + transaction.id);
  }
  await prisma.paymentMethod.update({
    where: { id: 'card-owner' },
    data: { deletedAt: new Date() },
  });
  await post(
    'owner',
    'transactions/wallet-topup',
    { amount, paymentMethodId: 'card-owner' },
    404,
  );
  assert.equal(await prisma.transactionLog.count({ where: { amount } }), 1);
  const subscription = { amount, userId: 'owner', membershipId: 'm-owner' };
  await post(
    'staff',
    'transactions/subscription',
    { ...subscription, membershipId: 'm-other' },
    404,
  );
  await post('owner', 'transactions/subscription', subscription, 403);
  await post('staff', 'transactions/subscription', subscription);
});
test('protected transaction history, summary, total and global reads', async () => {
  for (const path of [
    'transactions/user/owner',
    'transactions/user/owner/summary',
    'transactions/user/owner/total-spent',
    'transactions/paid-owner',
  ]) {
    await get('owner', path);
    await get('other', path, 404);
    await get('staff', path);
    await get('limited', path, 404);
  }
  assert.equal(
    (await get('owner', 'transactions/user/owner/summary')).summary.totalDebits,
    35,
  );
  assert.equal(
    (await get('owner', 'transactions/user/owner/total-spent')).totalSpent,
    35,
  );
  for (const path of [
    'invoices',
    'transactions',
    'refunds',
    'refunds/statistics',
    'disputes',
    'disputes/statistics',
  ]) {
    await get('other', path, 403);
    await get('limited', path, 403);
    await get('staff', path);
  }
});

const refund = { amount: 25, reason: 'Service was cancelled' };
test('refund verifies membership payment through invoice, rejects forged fields and protects history', async () => {
  const role = await prisma.role.create({
    data: {
      name: 'platform',
      users: { create: [{ userId: 'staff' }, { userId: 'processor' }] },
    },
  });
  for (const name of ['approve:refunds', 'process:refunds'])
    await prisma.permission.create({
      data: { name, roles: { create: { roleId: role.id } } },
    });
  for (const who of ['owner', 'other', 'staff'])
    await fixtureSettlement(prisma, refunds, 'paid-' + who);
  await prisma.transactionLog.create({
    data: {
      id: 'sub-ledger',
      userId: 'owner',
      type: 'subscription',
      amount: 25,
      reference: 'payment-owner',
      status: 'paid',
    },
  });
  await fixtureSettlement(prisma, refunds, 'sub-ledger', 'payment-owner');
  await post('owner', 'refunds', refund, 400);
  await post(
    'owner',
    'refunds',
    { ...refund, paymentId: 'payment-other' },
    404,
  );
  await post(
    'owner',
    'refunds',
    { ...refund, transactionLogId: 'paid-other' },
    404,
  );
  await post(
    'owner',
    'refunds',
    { ...refund, paymentId: 'payment-owner', transactionLogId: 'paid-owner' },
    400,
  );
  assert.equal(await prisma.refund.count(), 0);
  const {
    refund: { id },
  } = await post('owner', 'refunds', { ...refund, paymentId: 'payment-owner' });
  for (const path of ['refunds/' + id, 'refunds/user/owner']) {
    await get('other', path, 404);
    await get('owner', path);
    await get('staff', path);
  }
  await patch('owner', 'refunds/' + id + '/approve', {}, 403);
  await patch(
    'staff',
    'refunds/' + id + '/approve',
    { reviewedBy: 'someone' },
    400,
  );
  await patch(
    'staff',
    'refunds/' + id + '/process',
    { refundReference: 'invalid' },
    403,
  );
  assert.equal(
    (await patch('staff', 'refunds/' + id + '/reject')).refund.reviewedBy,
    'staff',
  );
});

test('concurrent approvals commit once and processing updates both logs atomically', async () => {
  const {
    refund: { id },
  } = await post('owner', 'refunds', {
    ...refund,
    amount: 35,
    transactionLogId: 'paid-owner',
  });
  const path = '/billing/refunds/' + id + '/approve';
  const responses = await Promise.all(
    [1, 2].map(() =>
      request(app.getHttpServer())
        .patch(path)
        .set('x-test-user', 'staff')
        .send({}),
    ),
  );
  assert.deepEqual(responses.map((r) => r.status).sort(), [200, 409]);
  assert.equal(
    await prisma.auditLog.count({
      where: { entityId: id, action: 'billing.refund.approve' },
    }),
    1,
  );
  await patch('staff', 'refunds/' + id + '/process', {}, 403);
  const processed = await patch('processor', 'refunds/' + id + '/process');
  assert.equal(processed.refund.reviewedBy, 'staff');
  assert.equal(processed.refund.stage, 'queued');
  const worker = app.get(RefundWorker);
  await Promise.all([worker.run(), worker.run()]);
  await prisma.refund.updateMany({
    where: { id, stage: 'verifying' },
    data: { nextCheck: new Date(0) },
  });
  await worker.run();
  assert.equal((await get('owner', 'refunds/' + id)).refund.stage, 'confirmed');
  assert.equal(
    await prisma.transactionLog.count({
      where: {
        userId: 'owner',
        type: 'refund',
        reference: 'paid-owner',
        status: 'paid',
        amount: 35,
      },
    }),
    1,
  );
  assert.equal(
    (
      await prisma.transactionLog.findUniqueOrThrow({
        where: { id: 'paid-owner' },
      })
    ).status,
    'refunded',
  );
  await patch(
    'staff',
    'refunds/' + id + '/process',
    { refundReference: 'repeat' },
    403,
  );
});
test('legacy and reassigned refund sources cannot be disclosed to the wrong payer or processed', async () => {
  const {
    refund: { id },
  } = await post('other', 'refunds', {
    ...refund,
    transactionLogId: 'paid-other',
  });
  await patch('staff', 'refunds/' + id + '/approve');
  const reassign = { where: { id: 'paid-other' }, data: { userId: 'limited' } };
  await assert.rejects(prisma.transactionLog.update(reassign), /immutable/);
  // Simulate a historical mismatch only on the isolated fixture, before checking read protection.
  await prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe(
      'ALTER TABLE "TransactionLog" DISABLE TRIGGER "fin05_amountMinor"',
    );
    await tx.transactionLog.update(reassign);
    await tx.$executeRawUnsafe(
      'ALTER TABLE "TransactionLog" ENABLE TRIGGER "fin05_amountMinor"',
    );
  });
  await get('other', 'refunds/' + id, 404);
  assert.equal((await get('other', 'refunds/user/other')).refunds.length, 0);
  await patch('processor', 'refunds/' + id + '/process', {}, 404);
  assert.equal(
    (await prisma.refund.findUniqueOrThrow({ where: { id } })).status,
    'approved',
  );
  assert.equal(
    await prisma.transactionLog.count({ where: { reference: 'paid-other' } }),
    0,
  );
  const legacy = await prisma.refund.create({
    data: { ...refund, userId: 'owner', status: 'approved' },
  });
  await patch('staff', 'refunds/' + legacy.id + '/process', {}, 409);
});

const matter = {
  reason: 'Incorrect billing',
  description: 'The service was not performed as agreed',
};
test('disputes check all four source types and deny foreign or deleted matters', async () => {
  const base = {
    subscriberId: 'owner',
    description: 'test',
    subject: 'subject',
  };
  await prisma.consultationRequest.create({
    data: {
      ...base,
      id: 'consultation',
      requestNumber: 'one',
      consultationType: 'test',
    },
  });
  await prisma.legalOpinionRequest.create({
    data: { ...base, id: 'opinion', requestNumber: 'two' },
  });
  await prisma.litigationCase.create({
    data: {
      subscriberId: 'owner',
      description: 'test',
      id: 'case',
      title: 'test',
      caseType: 'test',
      caseNumber: 'three',
    },
  });
  await post(
    'owner',
    'disputes',
    {
      ...matter,
      consultationId: 'consultation',
      serviceRequestId: 'service-owner',
    },
    400,
  );
  for (const [field, id] of [
    ['consultationId', 'consultation'],
    ['legalOpinionId', 'opinion'],
    ['litigationCaseId', 'case'],
    ['serviceRequestId', 'service-owner'],
  ]) {
    const body = { ...matter, [field]: id };
    const { dispute } = await post('owner', 'disputes', body);
    assert.equal(dispute.relatedEntityId, id);
    assert.equal(typeof dispute.ageInDays, 'number');
    await post('other', 'disputes', body, 404);
    await post('owner', 'disputes', body, 409);
    await get('other', 'disputes/' + dispute.id, 404);
    await get('owner', 'disputes/' + dispute.id);
  }
  await get('other', 'disputes/user/owner', 404);
  assert.equal((await get('owner', 'disputes/user/owner')).disputes.length, 4);
  await prisma.litigationCase.update({
    where: { id: 'case' },
    data: { deletedAt: new Date() },
  });
  assert.equal((await get('owner', 'disputes/user/owner')).disputes.length, 3);
  await post('owner', 'disputes', { ...matter, litigationCaseId: 'case' }, 404);
});

test('evidence and resolution enforce source ownership, staff grants and actor attribution', async () => {
  const { id } = await prisma.dispute.create({
    data: { ...matter, userId: 'other', serviceRequestId: 'service-other' },
  });
  const path = 'disputes/' + id;
  const evidence = { evidence: { document: 'receipt' } };
  await patch('owner', path + '/evidence', evidence, 404);
  await patch('limited', path + '/evidence', evidence, 404);
  assert.equal(
    (await prisma.dispute.findUniqueOrThrow({ where: { id } })).evidence,
    null,
  );
  await patch('other', path + '/evidence', evidence);
  await patch('staff', path + '/evidence', { evidence: { review: 'added' } });
  const resolution = { resolution: 'Corrected invoice issued' };
  await patch(
    'staff',
    path + '/resolve',
    { ...resolution, resolvedBy: 'other' },
    400,
  );
  await patch('limited', path + '/resolve', resolution, 403);
  const result = await patch('staff', path + '/resolve', resolution);
  assert.equal(result.dispute.resolvedBy, 'staff');
  assert.deepEqual(result.dispute.evidence, {
    document: 'receipt',
    review: 'added',
  });
  await patch('other', path + '/evidence', evidence, 409);
  assert.equal(
    await prisma.auditLog.count({
      where: { action: 'billing.dispute.evidence', entityId: id },
    }),
    2,
  );
});

test('legacy owner mismatches remain hidden and cannot receive evidence', async () => {
  const { id } = await prisma.dispute.create({
    data: { ...matter, userId: 'other', serviceRequestId: 'service-owner' },
  });
  await get('other', 'disputes/' + id, 404);
  await patch(
    'staff',
    'disputes/' + id + '/evidence',
    { evidence: { doc: 'blocked' } },
    404,
  );
  assert.equal(
    (await get('other', 'disputes/user/other')).disputes.some(
      (d: { id: string }) => d.id === id,
    ),
    false,
  );
});

test('a failure writing the audit entry rolls back the financial mutation', async () => {
  const body = {
    ...refund,
    transactionLogId: 'paid-staff',
    requestKey: randomUUID(),
  };
  const {
    refund: { id },
  } = await post('staff', 'refunds', body);
  await patch('staff', 'refunds/' + id + '/approve', {}, 403);
  await prisma.$executeRawUnsafe(
    `ALTER TABLE "AuditLog" ADD CONSTRAINT "no_refund" CHECK(action <> 'billing.refund.request') NOT VALID`,
  );
  try {
    const key = randomUUID();
    await post('staff', 'refunds', { ...body, requestKey: key }, 500);
    assert.equal(await prisma.refund.count({ where: { requestKey: key } }), 0);
  } finally {
    await prisma.$executeRawUnsafe(
      'ALTER TABLE "AuditLog" DROP CONSTRAINT "no_refund"',
    );
  }
  assert.equal(
    (
      await prisma.transactionLog.findUniqueOrThrow({
        where: { id: 'paid-staff' },
      })
    ).status,
    'paid',
  );
  assert.equal(
    await prisma.transactionLog.count({ where: { reference: 'paid-staff' } }),
    0,
  );
});

test('a transfer racing a service payment cannot charge the stale owner', async () => {
  const id = 'transfer';
  await prisma.serviceRequest.create({
    data: {
      id,
      subscriberId: 'owner',
      requestNumber: id,
      description: 'test',
      serviceType: 'test',
    },
  });
  const lock = new Client(cluster.config);
  await lock.connect();
  try {
    await lock.query('BEGIN');
    await lock.query(
      'UPDATE "ServiceRequest" SET "subscriberId"=$1 WHERE id=$2',
      ['other', id],
    );
    const pending = request(app.getHttpServer())
      .post('/billing/transactions/service-payment')
      .set('x-test-user', 'owner')
      .send({ amount: 50, serviceRequestId: id })
      .then((r) => r.status);
    const deadline = Date.now() + 5000;
    let blocked = false;
    while (!blocked && Date.now() < deadline) {
      const result = await lock.query(
        'SELECT 1 FROM pg_stat_activity WHERE pg_backend_pid() = ANY(pg_blocking_pids(pid))',
      );
      blocked = !!result.rowCount;
      if (!blocked) await new Promise((resolve) => setTimeout(resolve, 20));
    }
    await lock.query('COMMIT');
    assert.equal(await pending, 409);
    assert.ok(blocked);
    await post(
      'owner',
      'transactions/service-payment',
      { amount: 50, serviceRequestId: id },
      404,
    );
    assert.equal(
      await prisma.transactionLog.count({ where: { reference: id } }),
      0,
    );
  } finally {
    await lock.end();
  }
});

test('simultaneous dispute resolutions have one winner and one audit entry', async () => {
  const { id } = await prisma.dispute.create({
    data: { ...matter, userId: 'limited', serviceRequestId: 'service-limited' },
  });
  const results = await Promise.all(
    [1, 2].map((i) =>
      request(app.getHttpServer())
        .patch('/billing/disputes/' + id + '/resolve')
        .set('x-test-user', 'staff')
        .send({ resolution: 'Invoice corrected ' + i }),
    ),
  );
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
  assert.equal(
    await prisma.auditLog.count({
      where: { entityId: id, action: 'billing.dispute.resolve' },
    }),
    1,
  );
});

test('payment confirmation rechecks ownership and never posts against a reassigned service', async () => {
  const { transaction } = await post('owner', 'transactions/service-payment', {
    serviceRequestId: 'service-owner',
    amount: 90,
  });
  await prisma.serviceRequest.update({
    where: { id: 'service-owner' },
    data: { subscriberId: 'other' },
  });
  await patch('staff', 'transactions/' + transaction.id + '/paid', {}, 404);
  assert.equal(
    (
      await prisma.transactionLog.findUniqueOrThrow({
        where: { id: transaction.id },
      })
    ).status,
    'pending',
  );
  assert.equal(
    await prisma.auditLog.count({
      where: { entityId: transaction.id, action: 'billing.transaction.pay' },
    }),
    0,
  );
  const { transaction: other } = await post(
    'other',
    'transactions/service-payment',
    { serviceRequestId: 'service-owner', amount: 90 },
  );
  assert.equal(
    (await patch('staff', 'transactions/' + other.id + '/paid')).transaction
      .status,
    'paid',
  );
});

test('FIN-03 competing aliases cannot over-reserve, and an uncertain payout survives rollback', async () => {
  const requestBody = {
    ...refund,
    amount: 17,
    requestKey: randomUUID(),
    transactionLogId: 'sub-ledger',
  };
  const { refund: first } = await post('owner', 'refunds', requestBody);
  const { refund: second } = await post('owner', 'refunds', {
    ...refund,
    amount: 17,
    paymentId: 'payment-owner',
  });
  const source = await prisma.paymentSettlement.findUniqueOrThrow({
    where: { ledgerId: 'sub-ledger' },
  });
  const parent = refunds.captures.get(source.transactionId)!;
  refunds.captures.set(source.transactionId, { ...parent, currency: 'SAR' });
  await patch('staff', 'refunds/' + first.id + '/approve', {}, 409);
  refunds.captures.set(source.transactionId, parent);
  const candidates = [first.id, second.id] as string[];
  const result = await Promise.all(
    candidates.map((id) =>
      request(app.getHttpServer())
        .patch('/billing/refunds/' + id + '/approve')
        .set('x-test-user', 'staff')
        .send({}),
    ),
  );
  assert.deepEqual(result.map((x) => x.status).sort(), [200, 409]);
  const id = candidates[result.findIndex((x) => x.status === 200)];
  const path = 'refunds/' + id + '/process';
  const grant = { userId: 'processor' };
  await prisma.userRole.updateMany({
    where: { userId: 'staff' },
    data: { deletedAt: new Date() },
  });
  await patch('processor', path, {}, 403);
  await prisma.userRole.updateMany({
    where: { userId: 'staff' },
    data: { deletedAt: null },
  });
  await prisma.userRole.updateMany({
    where: grant,
    data: { deletedAt: new Date() },
  });
  await patch('processor', path, {}, 403);
  await prisma.userRole.updateMany({ where: grant, data: { deletedAt: null } });
  await patch('processor', path);
  const worker = app.get(RefundWorker);
  const count = () =>
    prisma.transactionLog.count({
      where: { type: 'refund', reference: 'sub-ledger' },
    });
  await prisma.$executeRawUnsafe(
    `ALTER TABLE "AuditLog" ADD CONSTRAINT "stop_confirm" CHECK(action <> 'billing.refund.confirmed') NOT VALID`,
  );
  try {
    await worker.run();
    assert.equal(await count(), 0);
    assert.equal(
      (await get('owner', 'refunds/' + id)).refund.stage,
      'verifying',
    );
    assert.equal(
      (
        await prisma.membershipPayment.findUniqueOrThrow({
          where: { id: 'payment-owner' },
        })
      ).status,
      'paid',
    );
  } finally {
    await prisma.$executeRawUnsafe(
      'ALTER TABLE "AuditLog" DROP CONSTRAINT "stop_confirm"',
    );
  }
  const proof = refunds.answers.get(id)!;
  const due = async () => {
    await prisma.refund.update({
      where: { id },
      data: { nextCheck: new Date(0) },
    });
    await worker.run();
  };
  refunds.answers.set(id, { ...proof, parent: 'wrong' });
  await due();
  assert.equal((await get('owner', 'refunds/' + id)).refund.stage, 'review');
  assert.equal(await count(), 0);
  refunds.answers.set(id, proof);
  await due();
  assert.equal(await count(), 1);
  assert.equal(refunds.calls.filter((x) => x === id).length, 1);
  assert.equal(
    (
      await prisma.membershipPayment.findUniqueOrThrow({
        where: { id: 'payment-owner' },
      })
    ).status,
    'partially_refunded',
  );
  await post(
    'owner',
    'refunds',
    { ...refund, amount: 8.01, paymentId: 'payment-owner' },
    409,
  );
  await assert.rejects(
    prisma.refundEvent.deleteMany({ where: { refundId: id } }),
  );
  await assert.rejects(
    prisma.refund.update({ where: { id }, data: { amount: 9 } }),
  );
  const stats = await get('staff', 'refunds/statistics');
  assert.equal(
    stats.statistics.byCurrency.find(
      (x: { currency: string }) => x.currency === 'EGP',
    ).confirmedMinor,
    '5200',
  );
});
test('FIN-03 a definitive failure releases only the verified reservation', async () => {
  const body = { ...refund, amount: 8, paymentId: 'payment-owner' };
  const {
    refund: { id },
  } = await post('owner', 'refunds', body);
  await patch('staff', 'refunds/' + id + '/approve');
  await patch('processor', 'refunds/' + id + '/process');
  refunds.failure = true;
  try {
    await app.get(RefundWorker).run();
  } finally {
    refunds.failure = false;
  }
  assert.equal((await get('owner', 'refunds/' + id)).refund.stage, 'failed');
  await post('owner', 'refunds', body);
});
