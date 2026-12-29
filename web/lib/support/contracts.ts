import { z } from 'zod';
import { available } from '../portal/access';
import { category, ticket, uuid } from '../records/contracts';

export function supportRights(raw: unknown, permissions: unknown) {
  const roles = available(raw).map((r) =>
    r.trim().toLowerCase().replaceAll('_', ' '),
  );
  const grants = available(permissions);
  const has = (verb: string) => grants.includes(verb + ':support-tickets');
  const supervisor =
    has('read') &&
    roles.some((r) => ['admin', 'system admin', 'platform'].includes(r));
  const agent = has('read') && roles.includes('support agent');
  return {
    read: agent || supervisor,
    agent,
    supervisor,
    report: supervisor && has('report'),
    assign: supervisor && has('assign'),
    manage: supervisor && has('manage'),
    update: agent && has('update'),
    remove: supervisor && roles.includes('system admin') && has('delete'),
  };
}
export type SupportRights = ReturnType<typeof supportRights>;
export const priorities = z.enum(['low', 'normal', 'high', 'urgent']);
export const states = z.enum(['open', 'in_progress', 'resolved', 'closed']);
export const summary = ticket.extend({
  assignedTo: uuid.nullish(),
  ageInDays: z.number().int(),
  priority: priorities,
  status: states,
});
export const detail = summary.extend({ description: z.string() });
export type Ticket = z.infer<typeof detail>;
export type Row = z.infer<typeof summary>;
const count = z.number().int().nonnegative();
export const workload = z
  .object({ assignedTo: uuid, open: count, inProgress: count, total: count })
  .refine((v) => v.total === v.open + v.inProgress);
export const statistics = z.object({
  totalOpen: count,
  totalInProgress: count,
  totalResolved: count,
  totalClosed: count,
  byCategory: z.record(category, count),
  byPriority: z.record(priorities, count),
  unassignedCount: count,
  overdueCount: count,
  averageResolutionTimeHours: z.number().nonnegative().nullable(),
});
export const number = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^TKT-[A-Z0-9]{1,12}-[A-F0-9]{4}$/);
export const quick = [
  'active',
  'open',
  'unassigned',
  'high-priority',
  'overdue',
  'requiring-attention',
] as const;
export const view = z.enum(['all', 'mine', 'agent', ...quick]);
export type View = z.infer<typeof view>;
const dates = {
  fromDate: z.iso.date().optional(),
  toDate: z.iso.date().optional(),
};
const validPeriod = ({
  fromDate,
  toDate,
}: {
  fromDate?: string;
  toDate?: string;
}) =>
  !fromDate ||
  !toDate ||
  (fromDate <= toDate &&
    Date.parse(toDate) - Date.parse(fromDate) < 366 * 86400000);
export const period = z.strictObject(dates).refine(validPeriod);
const page = z
  .string()
  .regex(/^[1-9]\d{0,3}$|^1000[01]$/)
  .optional();
export const filters = z
  .strictObject({
    view,
    page,
    ...dates,
    priority: priorities.optional(),
    category: category.optional(),
    status: states.optional(),
    isUnassigned: z.enum(['true', 'false']).optional(),
    orderBy: z
      .enum(['createdAt', 'updatedAt', 'priority', 'resolvedAt'])
      .optional(),
    orderDir: z.enum(['asc', 'desc']).optional(),
    agent: uuid.toLowerCase().optional(),
    maxAgeDays: z
      .string()
      .regex(/^[1-9]\d{0,3}$/)
      .refine((v) => Number(v) <= 3650)
      .optional(),
  })
  .refine(validPeriod)
  .refine((q) =>
    Object.keys(q).every((key) => {
      if (['view', 'page'].includes(key)) return true;
      if (key === 'agent') return q.view === 'agent';
      if (key === 'maxAgeDays') return q.view === 'overdue';
      return q.view === 'all';
    }),
  )
  .refine((q) => q.view !== 'agent' || !!q.agent);
export type Filters = z.infer<typeof filters>;
export type Query = Record<string, string | string[] | undefined>;
export function clean(query: Query) {
  return Object.fromEntries(
    Object.entries(query).filter(([, v]) => v !== '' && v !== undefined),
  );
}
export const simple = [
  'start-progress',
  'resolve',
  'close',
  'reopen',
  'delete',
] as const;
export type Operation = (typeof simple)[number] | 'assign' | 'priority';
const base = {
  id: uuid,
  revision: z.string().length(64),
  confirm: z.literal('yes'),
};
export const command = z.discriminatedUnion('op', [
  z.strictObject({
    ...base,
    op: z.literal('assign'),
    assignedTo: uuid.toLowerCase(),
  }),
  z.strictObject({ ...base, op: z.literal('priority'), priority: priorities }),
  z.strictObject({ ...base, op: z.enum(simple) }),
]);
export type Command = z.infer<typeof command>;
export function actions(r: SupportRights, self: string, t: Ticket) {
  const ops: Operation[] = [];
  if (!r.read || self === t.subscriberId) return ops;
  const active = t.status === 'open' || t.status === 'in_progress';
  if (active && r.update && t.assignedTo === self) {
    if (t.status === 'open') ops.push('start-progress');
    ops.push('resolve');
  }
  if (active && r.assign) ops.push('assign');
  if (r.manage) {
    if (t.status !== 'closed') ops.push('priority');
    if (t.status === 'resolved') ops.push('close');
    if (!active) ops.push('reopen');
  }
  if (t.status === 'closed' && r.remove) ops.push('delete');
  return ops;
}
