import { z } from 'zod';

export const areas = ['consultations', 'opinions', 'cases', 'calls'] as const;
export type Area = (typeof areas)[number];
export type Section = Area | 'membership' | 'quotas';
export const recordId =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const count = z.number().int().nonnegative();
const date = z.string().datetime();
const status = z.enum([
  'none',
  'unavailable',
  'legacy',
  'active',
  'paused',
  'pending_payment',
  'expired',
  'cancelled',
  'revoked',
]);
const code = z.enum([
  'CONSULTATION',
  'LEGAL_OPINION',
  'SERVICE_REQUEST',
  'LITIGATION',
  'CALL_REQUEST',
]);
export const membership = z
  .object({
    status,
    tier: z.string().max(160).nullable(),
    cycle: z.enum(['monthly', 'quarterly', 'yearly']).nullable(),
    startDate: date.nullable(),
    endDate: date.nullable(),
    autoRenew: z.boolean(),
    purchase: z
      .enum(['pending', 'confirmed', 'applied', 'expired', 'review'])
      .nullable(),
    included: z.array(code).max(5),
  })
  .strict();
const resource = { code, unit: z.enum(['minutes', 'requests']) };
const usage = {
  reserved: count.optional(),
  ...resource,
  used: count,
  startsAt: date,
  endsAt: date,
};
const quota = z
  .union([
    z
      .object({ ...resource, state: z.enum(['excluded', 'unavailable']) })
      .strict(),
    z
      .object({
        ...usage,
        state: z.literal('unlimited'),
        limit: z.null(),
        remaining: z.null(),
      })
      .strict(),
    z
      .object({
        ...usage,
        state: z.enum(['finite', 'exhausted']),
        limit: count,
        remaining: count,
      })
      .strict()
      .refine(
        (v) =>
          v.remaining === Math.max(0, v.limit - v.used - (v.reserved ?? 0)) &&
          (v.state === 'exhausted') === (v.remaining === 0),
      ),
  ])
  .refine((v) => (v.code === 'CALL_REQUEST') === (v.unit === 'minutes'));
export const quotas = z
  .object({ status, items: z.array(quota).length(5) })
  .strict()
  .refine(
    (v) =>
      new Set(v.items.map((i) => i.code)).size === 5 &&
      (v.status === 'active' ||
        v.items.every((i) => i.state === 'unavailable')),
  );
const summary = z
  .object({
    id: z.string().regex(recordId),
    reference: z.string().min(1).max(128),
    submittedAt: date,
    status: z.enum([
      'draft',
      'pending',
      'assigned',
      'scheduled',
      'in_progress',
      'quote_sent',
      'quote_accepted',
      'completed',
      'disputed',
      'cancelled',
      'closed',
      'no_show',
      'rescheduled',
    ]),
  })
  .strict();
import { opinion } from './legal';
export const detail = summary
  .extend({
    draft: opinion
      .extend({ version: z.string().regex(/^[1-9]\d{0,8}$/) })
      .nullable()
      .optional(),
    scheduledAt: date.nullable(),
    finishedAt: date.nullable(),
  })
  .strict();
export const history = z
  .object({
    page: z.number().int().min(1).max(9999),
    hasMore: z.boolean(),
    items: z.array(summary).max(10),
  })
  .strict();
