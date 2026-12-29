import { z } from 'zod';
export const sections = [
  'membership',
  'usage',
  'documents',
  'billing',
  'invoices',
  'transactions',
  'refunds',
  'disputes',
  'payment-methods',
  'support',
  'notifications',
  'preferences',
] as const;
export type Section = (typeof sections)[number];
export const section = z.enum(sections);
export function rights(raw: unknown, permissions: unknown) {
  const strings = (v: unknown): string[] =>
    Array.isArray(v) && v.every((s) => typeof s === 'string') ? v : [];
  const roles = strings(raw).map((r) =>
      r.trim().toLowerCase().replaceAll('_', ' '),
    ),
    p = strings(permissions);
  const role = (...names: string[]) => names.some((n) => roles.includes(n));
  const user = role('user');
  const billing = role('user', 'partner', 'platform', 'system admin');
  const support = user && p.includes('read:support-tickets');
  return {
    billing,
    extended: user || (role('system admin') && p.includes('read:memberships')),
    renewal: user,
    quotas:
      user ||
      role('partner') ||
      (role('platform', 'system admin') && p.includes('read:memberships')),
    support,
    create: support && p.includes('create:support-tickets'),
    edit: support && p.includes('update:support-tickets'),
    methods:
      role('subscriber', 'partner', 'platform', 'admin') &&
      p.includes('read:payment-methods'),
  };
}
export type Rights = ReturnType<typeof rights>;
export function accessible(key: Section, r: Rights, docs: boolean) {
  switch (key) {
    case 'notifications':
    case 'preferences':
      return true;
    case 'support':
      return r.support;
    case 'payment-methods':
      return r.methods;
    case 'documents':
      return docs || r.support;
    case 'usage':
      return r.quotas;
    default:
      return r.billing;
  }
}
export const uuid = z.uuid();
const date = z.iso.datetime({ offset: true }),
  text = z.string(),
  bool = z.boolean(),
  num = z.number().nonnegative();
export const membership = z.object({
  id: uuid,
  userId: uuid,
  tierId: z.number().int().positive(),
  startDate: date,
  endDate: date.nullish(),
  isActive: bool,
  autoRenew: bool,
  updatedAt: date,
});
export const status = z.object({
  isActive: bool,
  isExpired: bool,
  isExpiringSoon: bool,
  daysUntilExpiry: z.number().nullable(),
  autoRenew: bool,
});
export const quota = z.object({
  used: num,
  limit: num.nullable(),
  remaining: num.nullable(),
  isUnlimited: bool.optional(),
});
export const resources = [
  'consultations',
  'opinions',
  'services',
  'cases',
  'callMinutes',
] as const;
export const change = z.object({
  membershipId: uuid,
  oldTierId: num.nullable(),
  newTierId: num.nullable(),
  changedAt: date,
});
export const usage = z.object({
  membershipId: uuid,
  serviceId: text,
  usedAt: date,
  periodStart: date,
  periodEnd: date,
  isBilled: bool,
});
export const summary = z.object({
  serviceId: text,
  serviceName: text.nullish(),
  totalUsage: num,
  billedUsage: num,
  freeUsage: num,
});
const base = z.object({ id: uuid, createdAt: date, status: text });
const amount = { amount: num, currency: z.string().regex(/^[A-Z]{3}$/) };
export const invoice = base.extend({
  ...amount,
  membershipId: uuid,
  invoiceNumber: text,
  dueDate: date,
  isOverdue: bool,
});
export const transaction = base.extend({
  ...amount,
  userId: uuid,
  type: text,
  isDebit: bool,
  isCredit: bool,
});
export const refund = base.extend({
  ...amount,
  userId: uuid,
  transactionLogId: uuid.nullish(),
  reason: text,
  reviewedAt: date.nullish(),
  processedAt: date.nullish(),
});
export const dispute = base.extend({
  userId: uuid,
  reason: text,
  description: text,
  updatedAt: date,
  priority: text,
  resolution: text.nullish(),
  resolvedAt: date.nullish(),
  escalatedAt: date.nullish(),
  consultationId: uuid.nullish(),
  legalOpinionId: uuid.nullish(),
  litigationCaseId: uuid.nullish(),
  serviceRequestId: uuid.nullish(),
});
export const method = z.object({
  id: uuid,
  userId: uuid,
  type: z.enum([
    'credit_card',
    'debit_card',
    'wallet',
    'bank_transfer',
    'apple_pay',
    'google_pay',
    'mada',
  ]),
  maskedDetails: text.transform((v) => v.match(/(\d{4})$/)?.[1] ?? ''),
  isDefault: bool,
  isActive: z.literal(true),
  isVerified: bool,
  isExpiringSoon: bool,
});
export const category = z.enum([
  'general',
  'technical',
  'billing',
  'complaint',
]);
export const ticket = base.extend({
  subscriberId: uuid,
  ticketNumber: text,
  subject: text,
  category,
  priority: text,
  isAssigned: bool,
  isOverdue: bool,
  updatedAt: date,
  resolvedAt: date.nullish(),
});
export const ticketDetail = ticket.extend({ description: text });
export const attachment = z.object({
  fileName: text,
  isVerified: bool,
  uploadedAt: date,
});
export const notice = z.object({
  id: uuid,
  userId: uuid,
  title: text,
  titleAr: text.nullish(),
  message: text,
  messageAr: text.nullish(),
  createdAt: date,
  isRead: bool,
});
export const channel = z.enum(['in_app', 'email', 'sms', 'push', 'whatsapp']);
const event = z
  .string()
  .regex(/^(?:[A-Z][A-Z0-9_]{0,79}|[a-z][a-z0-9_]{0,63})$/);
export const preference = z.object({
  channel,
  eventType: z.union([event, z.literal('*')]),
  enabled: bool,
});
export const matterKey = {
  consultations: 'consultationId',
  opinions: 'legalOpinionId',
  litigation: 'litigationCaseId',
} as const;
export const matterKind = z.enum(['consultations', 'opinions', 'litigation']);
const confirm = z.literal('on');
const version = date;
const subject = text.trim().min(5).max(200),
  description = text.trim().min(20).max(10000);
export const command = z.discriminatedUnion('op', [
  z.strictObject({ op: z.literal('create'), subject, description, category }),
  z.strictObject({
    op: z.literal('edit'),
    id: uuid,
    version,
    subject,
    description,
  }),
  z.strictObject({ op: z.literal('reopen'), id: uuid, version, confirm }),
  z.strictObject({
    op: z.literal('renewal'),
    id: uuid,
    version,
    enabled: bool,
    confirm,
  }),
  z.strictObject({
    op: z.literal('refund'),
    id: uuid,
    amount: text
      .regex(/^\d{1,12}(\.\d{1,2})?$/)
      .transform(Number)
      .pipe(z.number().positive()),
    reason: text.trim().min(10).max(1000),
    confirm,
  }),
  z.strictObject({
    op: z.literal('dispute'),
    kind: matterKind,
    id: uuid,
    reason: text.trim().min(5).max(200),
    description,
    confirm,
  }),
  z.strictObject({
    op: z.literal('evidence'),
    id: uuid,
    version,
    note: text.trim().min(1).max(2000),
    confirm,
  }),
  z.strictObject({ op: z.literal('mark'), id: uuid, read: bool }),
  z.strictObject({ op: z.literal('remove'), id: uuid, confirm }),
  z.strictObject({
    op: z.enum([
      'readAll',
      'clear',
      'initialize',
      'reset',
      'deletePreferences',
    ]),
    confirm,
  }),
  z.strictObject({ op: z.literal('channel'), channel, enabled: bool, confirm }),
  z.strictObject({
    op: z.literal('event'),
    channel,
    eventType: event,
    enabled: bool,
  }),
]);
export type Command = z.infer<typeof command>;
export type Target = Command extends infer T
  ? T extends Command
    ? Omit<
        T,
        | 'subject'
        | 'description'
        | 'category'
        | 'confirm'
        | 'note'
        | 'reason'
        | 'amount'
      >
    : never
  : never;
// Billing currently supports SAR, EUR and USD. Never combine currencies or round an ambiguous amount.
function cents(row: { amount: number; currency: string }) {
  if (!['SAR', 'EUR', 'USD'].includes(row.currency)) return null;
  const parts = /^(\d{1,12})(?:\.(\d{1,2}))?$/.exec(String(row.amount));
  return parts ? Number(parts[1] + (parts[2] ?? '').padEnd(2, '0')) : null;
}
export function paidDebits(rows: z.infer<typeof transaction>[]) {
  const sums = new Map<string, number>();
  for (const row of rows) {
    if (row.status !== 'paid' || !row.isDebit || row.isCredit) continue;
    const units = cents(row);
    if (units === null) return [];
    const sum = (sums.get(row.currency) ?? 0) + units;
    if (!Number.isSafeInteger(sum) || sum > 99999999999999) return [];
    sums.set(row.currency, sum);
  }
  return Array.from(sums, ([currency, sum]) => ({
    currency,
    amount: sum / 100,
  }));
}
export function refundable(
  t: z.infer<typeof transaction>,
  rows: z.infer<typeof refund>[],
) {
  return (
    t.status === 'paid' &&
    t.isDebit &&
    !t.isCredit &&
    ['subscription', 'service_payment'].includes(t.type) &&
    t.amount > 0 &&
    cents(t) !== null &&
    !rows.some((r) => r.transactionLogId === t.id && r.status !== 'rejected')
  );
}
