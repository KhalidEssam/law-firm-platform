import { z } from 'zod';
import { recordId } from './customer-services';
export const recordSections = [
  'documents',
  'invoices',
  'transactions',
  'refunds',
  'disputes',
  'notifications',
  'tickets',
] as const;
export type RecordSection = (typeof recordSections)[number];
export const billingSections = [
  'invoices',
  'transactions',
  'refunds',
  'disputes',
] as const;
export function capability(section: RecordSection) {
  return section === 'documents' ||
    section === 'notifications' ||
    section === 'tickets'
    ? section
    : 'billing';
}
export function recordPath(section: RecordSection) {
  return (
    (capability(section) === 'billing' ? '/session/billing/' : '/session/') +
    section
  );
}
const id = z.string().regex(recordId);
const date = z.string().datetime({ offset: true });
const common = { id, created: date };
const target = z
  .object({
    section: z.enum([
      'consultations',
      'opinions',
      'cases',
      'calls',
      'invoices',
      'tickets',
    ]),
    id,
  })
  .strict()
  .nullable();
const file = z.object({ id, name: z.string().min(1).max(512) }).strict();
const money = {
  currency: z.enum(['EGP', 'SAR', 'USD', 'EUR']),
  amountMinor: z
    .string()
    .regex(/^(0|[1-9]\d{0,36})$/)
    .nullable(),
};
const ticket = z
  .object({
    ...common,
    section: z.literal('tickets'),
    number: z.string().min(1).max(128),
    category: z.enum(['technical', 'billing', 'general', 'complaint']),
    status: z.enum(['open', 'in_progress', 'resolved', 'closed']),
    updated: date,
    resolved: date.nullable(),
  })
  .strict();
const item = z.discriminatedUnion('section', [
  z
    .object({
      ...common,
      section: z.literal('documents'),
      name: file.shape.name,
      mime: z.string().max(160),
      size: z.number().int().nonnegative(),
      category: z.string().max(128).nullable(),
      review: z.enum([
        'pending',
        'not_requested',
        'verified',
        'rejected',
        'expired',
      ]),
      target,
    })
    .strict(),
  z
    .object({
      ...common,
      ...money,
      section: z.literal('invoices'),
      number: z.string().min(1).max(128),
      due: date,
      status: z.enum(['unpaid', 'paid', 'overdue', 'cancelled']),
    })
    .strict(),
  z
    .object({
      ...common,
      ...money,
      section: z.literal('transactions'),
      type: z.enum([
        'subscription',
        'wallet_topup',
        'service_payment',
        'refund',
      ]),
      status: z.enum([
        'pending',
        'paid',
        'failed',
        'refunded',
        'partially_refunded',
      ]),
    })
    .strict(),
  z
    .object({
      ...common,
      ...money,
      section: z.literal('refunds'),
      originalMinor: money.amountMinor.unwrap(),
      processed: date.nullable(),
      status: z.enum(['pending', 'approved', 'rejected', 'processed']),
    })
    .strict(),
  z
    .object({
      ...common,
      section: z.literal('disputes'),
      status: z.enum([
        'open',
        'under_review',
        'resolved',
        'escalated',
        'closed',
      ]),
      resolved: date.nullable(),
    })
    .strict(),
  z
    .object({
      ...common,
      section: z.literal('notifications'),
      read: z.boolean(),
      content: z
        .object({
          en: z.string().min(1).max(1000),
          ar: z.string().min(1).max(1000),
        })
        .strict()
        .nullable(),
      target,
    })
    .strict(),
  ticket,
]);
const fullTicket = ticket
  .extend({
    version: z
      .string()
      .regex(/^\d{1,17}$/)
      .optional(),
    subject: z.string().max(512),
    description: z.string().max(20000),
    attachments: z.array(file).max(10),
  })
  .strict();
const single = z.union([item, fullTicket]);
export type PersonalRecord = z.infer<typeof single>;
export function oneRecord(section: RecordSection, requested: string) {
  return single.refine(
    (r) =>
      r.section === section &&
      r.id === requested &&
      (section !== 'tickets' || 'attachments' in r),
  );
}
export function recordList(section: RecordSection, page: number) {
  return z
    .object({
      page: z.number().int().min(1).max(9999),
      items: z.array(item).max(10),
      hasMore: z.boolean(),
      totals: z.array(z.object(money).strict()).max(4),
      unread: z.number().int().nonnegative().nullable(),
    })
    .strict()
    .refine(
      (v) =>
        v.page === page &&
        v.items.every(
          (r) =>
            r.section === section &&
            (r.section !== 'notifications' || r.content === null),
        ) &&
        (section === 'notifications') === (v.unread !== null) &&
        (['invoices', 'transactions', 'refunds'].includes(section) ||
          v.totals.length === 0) &&
        new Set(v.totals.map((t) => t.currency)).size === v.totals.length,
    );
}
// All four ISO currencies in this contract use a scale of two. Never pass money through Number.
export function formatMinor(value: string, currency: string, lang: string) {
  const units = BigInt(value);
  const fraction = new Intl.NumberFormat(lang, {
    minimumIntegerDigits: 2,
  }).format(units % 100n);
  return new Intl.NumberFormat(lang, {
    style: 'currency',
    currency,
    currencyDisplay: 'code',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })
    .formatToParts(units / 100n)
    .map((part) => (part.type === 'fraction' ? fraction : part.value))
    .join('');
}
