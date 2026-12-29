import { z } from 'zod';
import { recordSchema, type Matter } from '../portal/records';
import { ensure } from '../records/api';
import { refund, dispute } from '../records/contracts';
import type { Context } from './context';
import * as c from './contracts';
export const routes = '/admin/routing',
  rules = routes + '/rules',
  templates = '/notifications/templates';
const one = c.ok(c.template);
const policy = z.object({ policy: c.policy }).transform((v) => v.policy);
const saved = z.object({ id: c.id, isActive: z.boolean() });
const success = { kind: 'saved' } as const;
export const requestPaths = {
  consultation: '/consultation-requests',
  legal_opinion: '/legal-opinion-requests',
  litigation: '/litigation-cases',
  call: '/call-requests',
};
export function assignable(type: keyof typeof requestPaths, r: Matter) {
  if (r.assignedProviderId || r.assignedLawyerId) return false;
  if (type === 'legal_opinion')
    return ['submitted', 'under_review'].includes(r.status);
  if (type === 'litigation')
    return (
      r.paymentStatus === 'pending' &&
      ['pending', 'assigned', 'quote_sent'].includes(r.status)
    );
  return r.status === 'pending';
}
export async function execute(
  { send, can, self }: Pick<Context, 'send' | 'can' | 'self'>,
  cmd: c.Command,
) {
  const permit = (key: string) => ensure(can(key), 403);
  switch (cmd.op) {
    case 'deleteReport': {
      permit('deleteReport:' + cmd.type);
      const path = '/reports/' + cmd.id;
      const record = await send(path, c.report);
      ensure(
        record.id === cmd.id &&
          record.reportType === cmd.type &&
          record.generatedAt === cmd.generatedAt &&
          ['completed', 'failed'].includes(record.status),
        409,
      );
      await send(path, z.undefined(), 'DELETE');
      return success;
    }
    case 'direct': {
      const { requestType: type, providerId, id } = cmd;
      permit('direct:' + type);
      const path = requestPaths[type] + '/' + id;
      const schema =
        type === 'call'
          ? z
              .object({ callRequest: recordSchema })
              .transform((r) => r.callRequest)
          : recordSchema;
      const row = await send(path, schema);
      ensure(
        row.id === id &&
          row.status === cmd.status &&
          (!cmd.updatedAt || row.updatedAt === cmd.updatedAt) &&
          assignable(type, row),
        409,
      );
      ensure(
        providerId !== row.clientId && providerId !== row.subscriberId,
        400,
      );
      const opinion = type === 'legal_opinion';
      const result = await send(
        path + '/assign',
        schema,
        type === 'consultation' ? 'PUT' : 'POST',
        opinion ? { lawyerId: providerId } : { providerId },
      );
      ensure(
        result.id === id &&
          (opinion ? result.assignedLawyerId : result.assignedProviderId) ===
            providerId,
        502,
      );
      return { kind: 'assigned', id: providerId } as const;
    }
    case 'generate': {
      permit('generate:' + cmd.type);
      const r = await send('/reports/generate/' + cmd.type, c.report, 'POST', {
        ...cmd.data,
        format: 'json',
      });
      ensure(r.reportType === cmd.type, 502);
      return { kind: 'report', status: r.status } as const;
    }
    case 'approve':
    case 'reject': {
      permit('approve:refunds');
      const path = '/billing/refunds/' + cmd.id,
        schema = z.object({ refund });
      const { refund: r } = await send(path, schema);
      ensure(r.userId !== self, 403);
      ensure(r.id === cmd.id && r.status === 'pending', 409);
      const result = await send(path + '/' + cmd.op, schema, 'PATCH', {
        reviewNotes: cmd.reviewNotes,
      });
      ensure(
        result.refund.id === cmd.id &&
          result.refund.status ===
            (cmd.op === 'approve' ? 'approved' : 'rejected'),
        502,
      );
      return success;
    }
    case 'review':
    case 'close':
    case 'priority':
    case 'resolve':
    case 'escalate': {
      permit('update:disputes');
      const { id, op, updatedAt, ...body } = cmd;
      const path = '/billing/disputes/' + id,
        schema = z.object({ dispute });
      const { dispute: r } = await send(path, schema);
      ensure(r.userId !== self, 403);
      ensure(
        r.id === id &&
          r.updatedAt === updatedAt &&
          c.disputeActions(r.status).includes(op),
        409,
      );
      const { dispute: a } = await send(
        path + '/' + op,
        schema,
        'PATCH',
        Object.keys(body).length ? body : undefined,
      );
      const status = {
        review: 'under_review',
        close: 'closed',
        escalate: 'escalated',
        resolve: 'resolved',
        priority: r.status,
      }[op];
      ensure(
        a.id === id &&
          a.status === status &&
          (cmd.op !== 'priority' || a.priority === cmd.priority),
        502,
      );
      return success;
    }
    case 'specialization-create': {
      permit('specializations:create');
      ensure(
        !(
          await send('/specializations', saved, 'POST', {
            ...cmd.data,
            isActive: false,
          })
        ).isActive,
        502,
      );
      return success;
    }
    case 'specialization-edit':
    case 'enable':
    case 'disable':
    case 'remove': {
      const sla = 'resource' in cmd ? cmd.resource === 'sla' : false;
      permit(
        sla
          ? 'manage:sla'
          : cmd.op === 'remove'
            ? 'specializations:delete'
            : 'specializations:update',
      );
      const path = (sla ? '/sla/policies/' : '/specializations/') + cmd.id;
      const row = sla
        ? await send(path, policy)
        : await send(path, c.specialization);
      ensure(
        row.id === cmd.id &&
          row.updatedAt === cmd.updatedAt &&
          row.isActive === (cmd.op === 'disable'),
        409,
      );
      if (cmd.op === 'remove') {
        await send(path, z.undefined(), 'DELETE');
        return success;
      }
      const edit = 'data' in cmd;
      const url =
        path + (edit ? '' : cmd.op === 'enable' ? '/activate' : '/deactivate');
      const result = sla
        ? await send(url, policy, 'POST')
        : await send(url, saved, 'PUT', edit ? cmd.data : undefined);
      ensure(
        result.id === cmd.id && result.isActive === (cmd.op === 'enable'),
        502,
      );
      return success;
    }
    case 'send':
    case 'send-templated': {
      permit('notification:' + cmd.op);
      const data = await send(
        cmd.op === 'send' ? '/notifications' : '/notifications/templated',
        c.receipt,
        'POST',
        cmd.data,
      );
      return {
        kind: 'receipt',
        stored: data.stored,
        email: data.email,
      } as const;
    }
    case 'test':
      permit('routing:test');
      return {
        kind: 'test',
        result: await send(rules + '/test', c.evaluation, 'POST', cmd.data),
      } as const;
    case 'assign':
    case 'reassign': {
      permit(cmd.op + ':' + cmd.data.requestType);
      const result = await send(
        routes + (cmd.op === 'assign' ? '/auto-assign' : '/reassign'),
        c.assignment,
        'POST',
        cmd.data,
      );
      ensure(result.requestId === cmd.data.requestId, 502);
      if (!result.success) return { kind: 'unassigned' } as const;
      ensure(
        result.providerId &&
          (cmd.op === 'assign' || result.providerId === cmd.data.newProviderId),
        502,
      );
      return { kind: 'assigned', id: result.providerId } as const;
    }
    case 'rule-create':
    case 'template-create': {
      const isRule = cmd.op === 'rule-create';
      permit(isRule ? 'routing:create' : 'template:create');
      const row = isRule
        ? await send(rules, c.ruleResponse, 'POST', cmd.data)
        : await send(templates, one, 'POST', {
            code: cmd.code,
            channel: cmd.channel,
            ...cmd.data,
          });
      ensure(!row.isActive && row.version === 1, 502);
      return success;
    }
    default: {
      const area =
        'area' in cmd
          ? cmd.area
          : cmd.op === 'rule-update'
            ? 'routing'
            : 'template';
      const op = cmd.op;
      permit(
        area +
          ':' +
          (op === 'render' || op === 'delete'
            ? op
            : op.endsWith('update')
              ? 'update'
              : 'activate'),
      );
      permit(area + ':read');
      const isRule = area === 'routing',
        path = (isRule ? rules : templates) + '/' + cmd.id;
      const fetchRow = (url: string, method = 'GET', data?: object) =>
        isRule
          ? send(url, c.ruleResponse, method, data)
          : send(url, one, method, data);
      const row = await fetchRow(path);
      ensure(row.id === cmd.id && row.version === cmd.version, 409);
      if (op === 'render')
        return {
          kind: 'preview',
          result: await send(path + '/render', c.preview, 'POST', {
            variables: cmd.variables,
          }),
        } as const;
      ensure(row.isActive === (op === 'deactivate'), 409);
      const version = cmd.version;
      if (op === 'delete') {
        const url = path + '?version=' + version;
        if (isRule)
          await send(
            url,
            z.object({
              message: z.literal('Routing rule deleted successfully'),
            }),
            'DELETE',
          );
        else await send(url, z.undefined(), 'DELETE');
        return success;
      }
      const result =
        'data' in cmd
          ? await fetchRow(path, 'PUT', { ...cmd.data, version })
          : await fetchRow(path + '/' + op, 'PATCH', { version });
      ensure(
        result.id === cmd.id &&
          result.version === version + 1 &&
          result.isActive === (op === 'activate'),
        502,
      );
      if ('code' in row)
        ensure(
          'code' in result &&
            row.code === result.code &&
            row.channel === result.channel,
          502,
        );
      return success;
    }
  }
}
export type Outcome =
  Awaited<ReturnType<typeof execute>> | { kind: 'error'; status: number };
