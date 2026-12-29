import { z } from 'zod';
import { types, reports } from './access';
export const count = z.int().nonnegative(),
  id = z.uuid(),
  version = z.int().min(1).max(2147483646);
export const line = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .regex(/^[^\r\n]+$/);
const body = z.string().max(6000).regex(/\S/),
  subject = line(200);
const requestType = z.enum(types),
  amount = z.number().min(0).max(1e12);
export const strategies = [
  'round_robin',
  'load_balanced',
  'specialized',
  'manual',
] as const;
const strategy = z.enum(strategies),
  priority = count.max(10000);
const list = (
  key: z.ZodType<string> = z
    .string()
    .max(100)
    .regex(/^\S(?:.*\S)?$/),
) =>
  key
    .array()
    .min(1)
    .max(50)
    .refine((v) => new Set(v).size === v.length)
    .optional();
const shared = { regions: list(), specializations: list() };
const ruleInput = z
  .strictObject({
    name: line(150),
    requestType,
    routingStrategy: strategy,
    priority,
    conditions: z.strictObject({
      ...shared,
      categories: list(),
      excludeCategories: list(),
      urgencies: list(),
      subscriberTiers: list(),
      minAmount: amount.optional(),
      maxAmount: amount.optional(),
    }),
    targetProviders: z.strictObject({
      ...shared,
      providerIds: list(id),
      excludeProviderIds: list(id),
      minRating: z.number().min(1).max(5).optional(),
      maxActiveRequests: z.int().positive().max(10000).optional(),
      requireCertification: z.boolean().optional(),
      minExperienceYears: count.max(100).optional(),
    }),
  })
  .refine(
    ({ conditions: c, targetProviders: p, routingStrategy: s }) =>
      (c.minAmount ?? 0) <= (c.maxAmount ?? Infinity) &&
      !c.categories?.some((k) =>
        c.excludeCategories?.some((x) => x.toLowerCase() === k.toLowerCase()),
      ) &&
      !p.providerIds?.some((k) => p.excludeProviderIds?.includes(k)) &&
      (s !== 'specialized' || !!p.specializations?.length),
  );
const code = z.string().regex(/^[a-z][a-z0-9_]{0,63}$/),
  channel = z.enum(['in_app', 'email']);
const variable = z
  .string()
  .regex(/^[a-zA-Z_][a-zA-Z0-9_]{0,49}$/)
  .refine((v) => !(v in Object.prototype) && v !== 'prototype');
const variables = z
  .array(
    z.strictObject({
      name: variable,
      required: z.boolean(),
      description: z.string().max(250).regex(/\S/).optional(),
      defaultValue: line(500).optional(),
    }),
  )
  .max(32);
const content = {
  name: line(120),
  subject: subject.optional(),
  subjectAr: subject.optional(),
  body,
  bodyAr: body,
  variables,
};
const templateInput = z.strictObject(content).refine((v) => {
  const names = new Set(v.variables.map((d) => d.name)),
    used = new Set<string>();
  if (names.size !== v.variables.length) return false;
  for (const text of [v.subject, v.subjectAr, v.body, v.bodyAr]) {
    if (!text) continue;
    let n = 0;
    const rest = text.replace(/\{\{([A-Za-z_]\w*)\}\}/g, (_, key: string) => {
      used.add(key);
      n++;
      return '';
    });
    if (n > 64 || /[{}]/.test(rest)) return false;
  }
  return (
    used.size === names.size && Array.from(used).every((k) => names.has(k))
  );
});
const values = z
  .record(variable, line(500))
  .refine((v) => Object.keys(v).length <= 32);
const meta = {
  id,
  version,
  isActive: z.boolean(),
  updatedAt: z.iso.datetime({ offset: true }),
};
export const rule = z.object({ ...ruleInput.shape, ...meta });
export const template = z.object({
  ...content,
  ...meta,
  code,
  channel,
  publishedAt: z.iso.datetime({ offset: true }).nullable(),
});
export type Rule = z.infer<typeof rule>;
export type Template = z.infer<typeof template>;
const recipient = {
  userId: id,
  relatedEntityId: id.optional(),
  relatedEntityType: requestType.optional(),
};
const related = (v: { relatedEntityId?: string; relatedEntityType?: string }) =>
  !!v.relatedEntityId === !!v.relatedEntityType;
const sample = line(100).optional();
const base = { id, version },
  area = z.enum(['routing', 'template']);
export const priorities = ['low', 'normal', 'high', 'urgent'] as const;
const stamp = { id, updatedAt: z.iso.datetime({ offset: true }) };
const spec = z.strictObject({
  name: line(100),
  nameAr: line(100),
  category: line(100),
  description: body.optional(),
  descriptionAr: body.optional(),
});
const minutes = z.int().positive();
const timing = z
  .strictObject({
    name: line(120),
    responseTime: minutes,
    resolutionTime: minutes,
    escalationTime: minutes.optional(),
  })
  .refine((v) => v.responseTime <= v.resolutionTime);
export const specialization = z.object({
  ...spec.shape,
  ...stamp,
  description: z.string().nullish(),
  descriptionAr: z.string().nullish(),
  isActive: z.boolean(),
});
export const policy = z.object({
  ...timing.shape,
  ...stamp,
  requestType,
  priority: z.enum(priorities),
  escalationTime: minutes.nullish(),
  isActive: z.boolean(),
});
export function disputeActions(status: string) {
  return status === 'resolved'
    ? ['close']
    : ['open', 'under_review', 'escalated'].includes(status)
      ? [
          ...(status === 'open' ? ['review'] : []),
          ...(status !== 'escalated' ? ['escalate'] : []),
          'priority',
          'resolve',
        ]
      : [];
}
export const command = z.discriminatedUnion('op', [
  z.strictObject({
    op: z.literal('deleteReport'),
    id,
    type: z.enum(reports),
    generatedAt: z.iso.datetime({ offset: true }),
  }),
  z.strictObject({
    op: z.literal('direct'),
    id,
    requestType: requestType.exclude(['service']),
    providerId: id,
    status: line(50),
    updatedAt: z.iso.datetime({ offset: true }).optional(),
  }),
  z.strictObject({ op: z.literal('specialization-create'), data: spec }),
  z.strictObject({
    op: z.literal('specialization-edit'),
    ...stamp,
    data: spec,
  }),
  z.strictObject({
    op: z.enum(['enable', 'disable', 'remove']),
    resource: z.enum(['specializations', 'sla']),
    ...stamp,
  }),
  z.strictObject({
    op: z.enum(['approve', 'reject']),
    id,
    reviewNotes: z.string().trim().min(1).max(2000),
  }),
  z.strictObject({ op: z.enum(['review', 'close']), ...stamp }),
  z.strictObject({
    op: z.literal('resolve'),
    ...stamp,
    resolution: z.string().trim().min(10).max(6000),
  }),
  z.strictObject({ op: z.literal('escalate'), ...stamp, escalatedTo: id }),
  z.strictObject({
    op: z.literal('priority'),
    ...stamp,
    priority: z.enum(priorities),
  }),
  z.strictObject({ op: z.literal('rule-create'), data: ruleInput }),
  z.strictObject({ op: z.literal('rule-update'), ...base, data: ruleInput }),
  z.strictObject({
    op: z.literal('template-create'),
    code,
    channel,
    data: templateInput,
  }),
  z.strictObject({
    op: z.literal('template-update'),
    ...base,
    data: templateInput,
  }),
  z.strictObject({
    op: z.enum(['activate', 'deactivate', 'delete']),
    area,
    ...base,
  }),
  z.strictObject({ op: z.literal('render'), ...base, variables: values }),
  z.strictObject({
    op: z.literal('test'),
    data: z.strictObject({
      requestType,
      category: sample,
      urgency: sample,
      subscriberTier: sample,
      region: sample,
      amount: amount.optional(),
      specializations: list(),
    }),
  }),
  z.strictObject({
    op: z.literal('assign'),
    data: z.strictObject({ requestId: id, requestType }),
  }),
  z.strictObject({
    op: z.literal('reassign'),
    data: z.strictObject({
      requestId: id,
      requestType,
      newProviderId: id,
      reason: z.string().trim().min(1).max(500),
    }),
  }),
  z.strictObject({
    op: z.literal('send'),
    data: z
      .strictObject({
        ...recipient,
        title: subject,
        titleAr: subject.optional(),
        message: body,
        messageAr: body.optional(),
      })
      .refine(related),
  }),
  z.strictObject({
    op: z.literal('send-templated'),
    data: z
      .strictObject({ ...recipient, templateCode: code, variables: values })
      .refine(related),
  }),
  z.strictObject({
    op: z.literal('generate'),
    type: z.enum(reports),
    data: z
      .strictObject({
        name: line(120),
        startDate: z.iso.date(),
        endDate: z.iso.date(),
      })
      .refine((d) => d.startDate <= d.endDate),
  }),
]);
export type Command = z.infer<typeof command>;
export const ok = <T>(data: z.ZodType<T>) =>
  z.object({ success: z.literal(true), data }).transform((r) => r.data);
export const ruleResponse = z.object({ rule }).transform((r) => r.rule);
export const preview = ok(
  z.object({
    subject: z.string().optional(),
    subjectAr: z.string().optional(),
    body: z.string(),
    bodyAr: z.string(),
  }),
);
export const receipt = ok(
  z.object({
    id,
    stored: z.boolean(),
    email: z.enum(['accepted', 'failed', 'suppressed', 'unavailable']),
  }),
);
const match = z.object({ id, priority, strategy });
export const evaluation = z.object({
  matchingRule: match.nullable(),
  evaluatedRules: match.extend({ matched: z.boolean() }).array(),
});
export const assignment = z.object({
  success: z.boolean(),
  requestId: id,
  providerId: id.optional(),
});
export const report = z.object({
  id,
  name: z.string(),
  reportType: z.enum(reports),
  generatedAt: z.iso.datetime({ offset: true }),
  status: z.enum(['pending', 'processing', 'completed', 'failed', 'retrying']),
});
