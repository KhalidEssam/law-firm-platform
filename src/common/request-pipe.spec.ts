import { UpdateOpinionRequestDto } from '../core/application/legal-opinion/legal-opinion-request.dtos';
import { CreateWalletTopupDto } from '../core/application/billing/dto/transaction-log.dto';
import { BadRequestException, type Type } from '@nestjs/common';
import { ListUsersQueryDto } from '../../application/dtos';
import {
  ToggleAutoRenewDto,
  CreateMembershipTierDto,
  PauseMembershipRequestDto,
} from '../core/application/membership/dto/membership.dto';
import { ListMembershipInvoicesQueryDto } from '../core/application/billing/dto/membership-invoice.dto';
import {
  AddPaymentMethodDto,
  ListPaymentMethodsDto,
} from '../core/application/payment-method/dtos/payment-method.dto';
import { UploadRequest, BulkVerify } from '../interface/http/document.requests';
import {
  RecordMetricBatchDto,
  CleanupQuery,
} from '../interface/http/reports.requests';
import { SlaBatchPipe } from '../interface/http/sla.requests';
import { Email } from '../core/domain/user/value-objects/email.vo';
import { requestPipe } from './request-pipe';
import { PositiveIdPipe, DaysQuery } from './request-validation';

const pipe = requestPipe();
const body = (metatype: Type, input: unknown) =>
  pipe.transform(input, { type: 'body', metatype });
const query = (metatype: Type, input: unknown) =>
  pipe.transform(input, { type: 'query', metatype });
const bad = async (p: Promise<unknown>) =>
  expect(p).rejects.toBeInstanceOf(BadRequestException);
describe('HTTP request contracts', () => {
  it('keeps native false distinct from text and rejects extra authority fields', async () => {
    expect(
      (await body(ToggleAutoRenewDto, { autoRenew: false })).autoRenew,
    ).toBe(false);
    for (const value of ['true', 'false', 0, 1, null, {}, undefined])
      await bad(body(ToggleAutoRenewDto, { autoRenew: value }));
    await bad(
      body(ToggleAutoRenewDto, { autoRenew: false, userId: 'foreign' }),
    );
    await bad(body(ToggleAutoRenewDto, [{ autoRenew: true }]));
  });
  it('parses only canonical boolean filters', async () => {
    expect(
      await query(ListUsersQueryDto, {
        emailVerified: 'false',
        mobileVerified: 'true',
      }),
    ).toMatchObject({ emailVerified: false, mobileVerified: true });
    for (const emailVerified of ['0', 'False', 'yes', '', ['true', 'false']])
      await bad(query(ListUsersQueryDto, { emailVerified }));
  });
  it.each([
    '-1',
    '+1',
    '1.5',
    '01',
    '1e2',
    '1x',
    '0x10',
    'Infinity',
    'NaN',
    ' ',
    '',
    '2147483648',
  ])('rejects non-canonical or overflowing integers %j', async (value) => {
    await bad(query(ListUsersQueryDto, { limit: value }));
    await bad(query(DaysQuery, { days: value }));
    await bad(query(CleanupQuery, { olderThanDays: value }));
    expect(() => new PositiveIdPipe().transform(value)).toThrow(
      BadRequestException,
    );
  });
  it('enforces bounded pagination and ordered dates', async () => {
    expect(
      await query(ListMembershipInvoicesQueryDto, {
        offset: '0',
        limit: '100',
      }),
    ).toMatchObject({ offset: 0, limit: 100 });
    for (const input of [
      { limit: '101' },
      { offset: '100001' },
      { limit: ['1'] },
      { dueAfter: '2026-02-29' },
      { dueAfter: '2026-02-10', dueBefore: '2026-02-01' },
    ])
      await bad(query(ListMembershipInvoicesQueryDto, input));
    await bad(body(PauseMembershipRequestDto, { pauseUntil: 1234 }));
    await bad(body(PauseMembershipRequestDto, { pauseUntil: '2026-02-30' }));
    expect(
      (await body(PauseMembershipRequestDto, { pauseUntil: '2028-02-29' }))
        .pauseUntil,
    ).toBeInstanceOf(Date);
  });
  it('requires a retention period and validates preview independently', async () => {
    for (const olderThanDays of [undefined, '0', '3651', ['90', '90']])
      await bad(query(CleanupQuery, { olderThanDays }));
    expect(
      await query(CleanupQuery, { olderThanDays: '90', preview: 'false' }),
    ).toMatchObject({ olderThanDays: 90, preview: false });
  });
  it('checks tier flags, nested quota and numeric types', async () => {
    const tier = {
      name: 'Local',
      price: 15,
      billingCycle: 'monthly',
      quota: { consultations: 2 },
      isActive: false,
    };
    expect((await body(CreateMembershipTierDto, tier)).isActive).toBe(false);
    for (const patch of [
      { isActive: 'false' },
      { isActive: null },
      { freeEnrollment: 'false' },
      { quota: [] },
      { quota: { consultations: '2' } },
      { quota: { userId: 'foreign' } },
    ])
      await bad(body(CreateMembershipTierDto, { ...tier, ...patch }));
  });
  it('keeps upload flags textual, rejects unexpected keys and duplicate document ids', async () => {
    await body(UploadRequest, { reviewRequested: 'false' });
    for (const fields of [
      { reviewRequested: '0' },
      { uploadedBy: 'someone' },
      { category: 'unsupported' },
    ])
      await bad(body(UploadRequest, fields));
    const id = '86d3fc88-982a-411f-8aa6-b6d9d66094ac';
    for (const documentIds of [[], [id, id], ['invalid']])
      await bad(body(BulkVerify, { documentIds }));
  });
  it('validates type-specific display details and sort columns', async () => {
    await body(AddPaymentMethodDto, {
      type: 'wallet',
      details: { walletId: 'wallet' },
    });
    await bad(
      body(AddPaymentMethodDto, { type: 'wallet', details: { brand: 'card' } }),
    );
    await bad(query(ListPaymentMethodsDto, { sortBy: 'details' }));
  });
  it('reports indexes without reflecting arbitrary field names or values', async () => {
    const metric = { metricName: 'sales', metricType: 'counter', value: 1 };
    for (const [promise, path] of [
      [
        body(RecordMetricBatchDto, {
          metrics: [
            metric,
            { ...metric, dimensions: { sensitiveKey: 'sensitiveValue' } },
          ],
        }),
        'metrics.1.dimensions',
      ],
      [
        new SlaBatchPipe().transform([{ priority: 'sensitiveValue' }]),
        'items.0.priority',
      ],
    ] as const) {
      const failure = await promise.then(
        () => null,
        (e: BadRequestException) => e.getResponse(),
      );
      expect(JSON.stringify(failure)).toContain(path);
      expect(JSON.stringify(failure)).not.toMatch(/sensitive/);
    }
  });
  it('limits flexible metadata without accepting nested authority as command fields', async () => {
    const input = { amount: 10, currency: 'EGP', paymentMethodId: 'fixture' };
    await body(CreateWalletTopupDto, {
      ...input,
      metadata: { purpose: 'test' },
    });
    for (const metadata of [
      'text',
      [],
      { x: 'x'.repeat(8193) },
      { a: { b: { c: { d: { e: { f: 1 } } } } } },
      Object.fromEntries(Array.from({ length: 101 }, (_, i) => [i, true])),
    ])
      await bad(body(CreateWalletTopupDto, { ...input, metadata }));
  });
  it('distinguishes omission from null in mapped PATCH and PUT inputs', async () => {
    await body(UpdateOpinionRequestDto, { subject: 'Updated summary' });
    await bad(body(UpdateOpinionRequestDto, { subject: null }));
  });
  it('can rehydrate users with longer top-level domains', () => {
    expect(Email.create('test@example.invalid').getValue()).toBe(
      'test@example.invalid',
    );
  });
});
