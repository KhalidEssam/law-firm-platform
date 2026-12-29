import { z } from 'zod';
import * as c from './contracts';
import { allowed } from '../portal/access';
import { portalApi } from '../portal/api';
import type { Outcome } from '../auth/account';

export class Unavailable extends Error {
  constructor(readonly status: number) {
    super('Personal resource unavailable');
  }
}
export function ensure(condition: unknown, status = 404): asserts condition {
  if (!condition) throw new Unavailable(status);
}
export function unwrap<T>(result: Outcome<T>) {
  if (!result.ok) throw new Unavailable(result.status);
  return result.data;
}
export const size = 10;
const success = z.object({ success: z.literal(true) });
const ok = <T>(schema: z.ZodType<T>) =>
  success.extend({ data: schema }).transform((r) => r.data);
const count = z.number().int().nonnegative();
export function personalApi(
  origin: string,
  token: string,
  user: string,
  rights: c.Rights,
  grants: string[],
  ownerOnly: boolean,
  request: typeof fetch = fetch,
) {
  const cases = portalApi(origin, token, user, request);
  const notices = '/notifications',
    inbox = notices + '/user/' + user,
    prefs = notices + '/preferences/user/' + user,
    support = '/support-tickets';
  const send = privateRequest(origin, token, user, request);
  const page = (p: number) => {
    ensure(Number.isInteger(p) && p >= 1 && p <= 10000, 400);
    return '?limit=11&offset=' + (p - 1) * size;
  };
  function own<T extends { userId: string }>(row: T) {
    ensure(row.userId === user);
    return row;
  }
  function match<T extends { id: string }>(row: T, id: string) {
    ensure(row.id === id);
    return row;
  }
  const member = z
    .object({ membership: c.membership.nullable() })
    .transform((v) => v.membership && own(v.membership));
  async function membership() {
    ensure(rights.billing, 403);
    return send('/memberships/me', member);
  }
  async function tickets(p = 1) {
    ensure(rights.support, 403);
    const { tickets } = await send(
      support + '/user/' + user + page(p),
      z.object({ tickets: c.ticket.array() }),
    );
    ensure(tickets.every((t) => t.subscriberId === user));
    return tickets;
  }
  const ticketResponse = z.object({ ticket: c.ticketDetail }).transform((v) => {
    ensure(v.ticket.subscriberId === user);
    return v.ticket;
  });
  async function ticket(id: string) {
    ensure(rights.support, 403);
    return match(
      await send(support + '/' + c.uuid.parse(id), ticketResponse),
      id,
    );
  }
  const preferenceList = () =>
    send(
      prefs,
      ok(
        z.object({ userId: c.uuid, preferences: c.preference.array() }),
      ).transform((v) => own(v).preferences),
    );
  function billing(
    key: 'transactions',
    id?: string,
  ): Promise<z.infer<typeof c.transaction>[]>;
  function billing(
    key: 'refunds',
    id?: string,
  ): Promise<z.infer<typeof c.refund>[]>;
  function billing(
    key: 'disputes',
    id?: string,
  ): Promise<z.infer<typeof c.dispute>[]>;
  async function billing(
    key: 'transactions' | 'refunds' | 'disputes',
    id?: string,
  ) {
    ensure(rights.billing, 403);
    const schemas = {
      transactions: c.transaction,
      refunds: c.refund,
      disputes: c.dispute,
    };
    const schema = schemas[key];
    const base = '/billing/' + key + '/';
    // The self list also verifies legacy refund/dispute sources. Staff detail access alone does not.
    const result = await send(
      base + 'user/' + user,
      z.record(z.string(), z.unknown()),
    );
    const list = z.array(schema).safeParse(result[key]);
    ensure(list.success, 502);
    const rows = list.data.map((row) => own(row));
    if (id) {
      ensure(rows.some((r) => r.id === id));
      const single = await send(
        base + c.uuid.parse(id),
        z.record(z.string(), z.unknown()),
      );
      const parsed = schema.safeParse(single[key.slice(0, -1)]);
      ensure(parsed.success, 502);
      return [match(own(parsed.data), id)];
    }
    return rows;
  }
  async function documents(
    source: 'opinions' | 'litigation' | 'support',
    id: string,
  ) {
    if (source === 'support') {
      const parent = await ticket(id);
      const files = await send(
        '/documents/request/support_ticket/' + parent.id,
        z.object({ data: c.attachment.array() }),
      );
      return files.data;
    }
    ensure(ownerOnly && allowed(grants, source), 403);
    unwrap(await cases.list(source));
    const parent = unwrap(await cases.detail(source, id));
    return unwrap(await cases.attachments(source, parent));
  }
  async function write(cmd: c.Command) {
    switch (cmd.op) {
      case 'create': {
        ensure(rights.create, 403);
        await tickets();
        const { subject, description, category } = cmd;
        const saved = await send(support, ticketResponse, 'POST', {
          subject,
          description,
          category,
        });
        return '/portal/support/' + saved.id;
      }
      case 'edit':
      case 'reopen': {
        ensure(rights.edit, 403);
        const t = await ticket(cmd.id);
        const edit = cmd.op === 'edit';
        ensure(
          t.updatedAt === cmd.version &&
            (edit
              ? t.status === 'open'
              : ['resolved', 'closed'].includes(t.status)),
          409,
        );
        const saved = match(
          await send(
            support + '/' + t.id + (edit ? '' : '/reopen'),
            ticketResponse,
            'PATCH',
            edit
              ? { subject: cmd.subject, description: cmd.description }
              : undefined,
          ),
          t.id,
        );
        ensure(
          edit
            ? saved.subject === cmd.subject &&
                saved.description === cmd.description
            : saved.status === 'open',
          409,
        );
        break;
      }
      case 'renewal': {
        ensure(rights.renewal, 403);
        const m = await membership();
        ensure(
          m &&
            m.id === cmd.id &&
            m.isActive &&
            m.updatedAt === cmd.version &&
            m.autoRenew !== cmd.enabled,
          409,
        );
        const { status } = await send(
          '/memberships/' + m.id + '/status',
          z.object({ status: c.status }),
        );
        ensure(
          status.isActive &&
            !status.isExpired &&
            status.autoRenew === m.autoRenew,
          409,
        );
        const saved = await send(
          '/memberships/' + m.id + '/auto-renew',
          member,
          'PATCH',
          { autoRenew: cmd.enabled },
        );
        ensure(saved?.id === m.id && saved.autoRenew === cmd.enabled, 409);
        break;
      }
      case 'refund': {
        const [t] = await billing('transactions', cmd.id);
        ensure(
          c.refundable(t, await billing('refunds')) && cmd.amount <= t.amount,
          409,
        );
        const res = await send(
          '/billing/refunds',
          z.object({ refund: c.refund }),
          'POST',
          {
            transactionLogId: t.id,
            amount: cmd.amount,
            currency: t.currency,
            reason: cmd.reason,
          },
        );
        const saved = own(res.refund);
        ensure(
          saved.transactionLogId === t.id &&
            saved.amount === cmd.amount &&
            saved.currency === t.currency,
          502,
        );
        return '/portal/refunds/' + saved.id;
      }
      case 'dispute': {
        ensure(rights.billing && allowed(grants, cmd.kind), 403);
        unwrap(await cases.list(cmd.kind));
        const target = unwrap(await cases.detail(cmd.kind, cmd.id));
        const field = c.matterKey[cmd.kind];
        const result = await send(
          '/billing/disputes',
          z.object({ dispute: c.dispute }),
          'POST',
          {
            [field]: target.id,
            reason: cmd.reason,
            description: cmd.description,
          },
        );
        ensure(own(result.dispute)[field] === target.id, 502);
        return '/portal/disputes/' + result.dispute.id;
      }
      case 'evidence': {
        const [d] = await billing('disputes', cmd.id);
        ensure(
          ['open', 'under_review', 'escalated'].includes(d.status) &&
            d.updatedAt === cmd.version,
          409,
        );
        const key = 'statement_' + crypto.randomUUID();
        const result = await send(
          '/billing/disputes/' + d.id + '/evidence',
          z.object({
            dispute: c.dispute.extend({
              evidence: z.record(z.string(), z.unknown()),
            }),
          }),
          'PATCH',
          { evidence: { [key]: cmd.note } },
        );
        ensure(
          match(own(result.dispute), d.id).evidence[key] === cmd.note,
          502,
        );
        break;
      }
      case 'mark':
      case 'remove': {
        const path = notices + '/' + cmd.id;
        const item = match(own(await send(path, ok(c.notice))), cmd.id);
        if (cmd.op === 'remove') await send(path, z.undefined(), 'DELETE');
        else {
          ensure(item.isRead !== cmd.read, 409);
          const saved = await send(
            path + (cmd.read ? '/read' : '/unread'),
            ok(c.notice),
            'PATCH',
          );
          ensure(match(own(saved), item.id).isRead === cmd.read, 502);
        }
        break;
      }
      case 'readAll':
        await send(
          inbox + '/read-all',
          ok(z.object({ markedCount: count })),
          'POST',
        );
        break;
      case 'clear':
        await send(inbox, ok(z.object({ deletedCount: count })), 'DELETE');
        break;
      case 'event': {
        const current = await preferenceList();
        ensure(
          current.some(
            (p) =>
              p.channel === cmd.channel &&
              p.eventType === cmd.eventType &&
              p.enabled !== cmd.enabled,
          ),
          409,
        );
        const saved = await send(prefs, ok(c.preference), 'POST', {
          channel: cmd.channel,
          eventType: cmd.eventType,
          enabled: cmd.enabled,
        });
        ensure(
          saved.channel === cmd.channel &&
            saved.eventType === cmd.eventType &&
            saved.enabled === cmd.enabled,
          502,
        );
        break;
      }
      case 'channel':
        await send(
          prefs +
            '/channel/' +
            cmd.channel +
            (cmd.enabled ? '/enable-all' : '/disable-all'),
          success,
          'POST',
        );
        break;
      case 'initialize':
      case 'reset':
        await send(prefs + '/' + cmd.op, ok(c.preference.array()), 'POST');
        break;
      case 'deletePreferences':
        await send(prefs, ok(z.object({ deletedCount: count })), 'DELETE');
        break;
    }
  }
  return {
    membership,
    billing,
    tickets,
    ticket,
    documents,
    write,
    preferences: preferenceList,
    async matters(kind: z.infer<typeof c.matterKind>, p: number) {
      ensure(allowed(grants, kind), 403);
      return unwrap(await cases.list(kind, p));
    },
    async invoices(m: z.infer<typeof c.membership>, id?: string) {
      ensure(rights.billing && m.userId === user, 403);
      const base = '/billing/invoices/';
      const rows = id
        ? [
            match(
              (
                await send(
                  base + c.uuid.parse(id),
                  z.object({ invoice: c.invoice }),
                )
              ).invoice,
              id,
            ),
          ]
        : (
            await send(
              base + 'membership/' + m.id,
              z.object({ invoices: c.invoice.array() }),
            )
          ).invoices;
      ensure(rows.every((r) => r.membershipId === m.id));
      return rows;
    },
    async plan(m: z.infer<typeof c.membership>, p: number) {
      ensure(rights.extended && m.userId === user, 403);
      const base = '/memberships/' + m.id;
      const [{ status }, { history }] = await Promise.all([
        send(base + '/status', z.object({ status: c.status })),
        send(
          base + '/change-history' + page(p),
          z.object({ history: c.change.array() }),
        ),
      ]);
      ensure(history.every((h) => h.membershipId === m.id));
      return { status, history };
    },
    async usage(m: z.infer<typeof c.membership>, p: number, selected?: string) {
      ensure(rights.quotas && m.userId === user, 403);
      const base = '/memberships/' + m.id;
      const quotas = await Promise.all(
        c.resources.map(async (name) => ({
          name,
          ...(await send(base + '/quota/' + name, z.object({ quota: c.quota })))
            .quota,
        })),
      );
      if (!rights.extended) return { quotas };
      const path = base + '/service-usage';
      const { summary } = await send(
        path + '/summary',
        z.object({ summary: c.summary.array() }),
      );
      const service = summary.find(
        (s) =>
          s.serviceId === selected &&
          /^[a-zA-Z0-9_-]{1,120}$/.test(s.serviceId),
      );
      const { usage } = await send(
        path + page(p) + (service ? '&serviceId=' + service.serviceId : ''),
        z.object({ usage: c.usage.array() }),
      );
      ensure(
        usage.every(
          (u) =>
            u.membershipId === m.id &&
            (!service || u.serviceId === service.serviceId),
        ),
      );
      const remaining = service
        ? (
            await send(
              path + '/' + service.serviceId + '/remaining',
              z.object({ quota: c.quota }),
            )
          ).quota
        : undefined;
      return { quotas, summary, usage, service, remaining };
    },
    async methods(p: number) {
      ensure(rights.methods, 403);
      const response = await send(
        '/payment-methods/my-methods?page=' + p + '&limit=10',
        z.object({
          data: c.method.array(),
          pagination: z.object({ total: count }),
        }),
      );
      const items = response.data.map(own);
      const preferred = await send(
        '/payment-methods/my-default',
        c.method,
      ).catch((e) => {
        if (e instanceof Unavailable && e.status === 404) return null;
        throw e;
      });
      if (preferred) ensure(own(preferred).isDefault, 409);
      ensure(
        items.every((item) => item.isDefault === (item.id === preferred?.id)),
        409,
      );
      return {
        items,
        preferred:
          preferred && !items.some((item) => item.id === preferred.id)
            ? preferred
            : null,
        more: response.pagination.total > p * size,
      };
    },
    async notifications(p: number, filter: string) {
      const [rows, stats] = await Promise.all([
        send(
          notices +
            page(p) +
            (filter === 'unread'
              ? '&isRead=false'
              : filter === 'read'
                ? '&isRead=true'
                : ''),
          success.extend({
            data: c.notice.array(),
            pagination: z.object({ total: count }),
          }),
        ),
        send(inbox + '/unread/count', ok(z.object({ unreadCount: count }))),
      ]);
      return {
        items: rows.data.map(own),
        unread: stats.unreadCount,
        more: rows.pagination.total > p * size,
      };
    },
  };
}
export function privateRequest(
  origin: string,
  token: string,
  user: string,
  request: typeof fetch = fetch,
) {
  return async function send<T>(
    path: string,
    schema: z.ZodType<T>,
    method = 'GET',
    body?: object,
  ): Promise<T> {
    ensure(c.uuid.safeParse(user).success, 403);
    try {
      const res = await request(origin + path, {
        method,
        headers: {
          Accept: 'application/json',
          Authorization: 'Bearer ' + token,
          ...(body ? { 'Content-Type': 'application/json' } : {}),
        },
        cache: 'no-store',
        redirect: 'error',
        signal: AbortSignal.timeout(8000),
        body: body ? JSON.stringify(body) : undefined,
      });
      ensure(res.ok, res.status);
      const parsed = schema.safeParse(
        res.status === 204 ? undefined : await res.json(),
      );
      ensure(parsed.success, 502);
      return parsed.data;
    } catch (e) {
      if (e instanceof Unavailable) throw e;
      throw new Unavailable(503);
    }
  };
}
