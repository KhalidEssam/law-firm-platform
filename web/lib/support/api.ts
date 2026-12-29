import { createHash } from 'node:crypto';
import { z } from 'zod';
import { attachment, uuid } from '../records/contracts';
import { ensure, privateRequest } from '../records/api';
import * as c from './contracts';

const root = '/support-tickets',
  size = 10;
const slice = z.object({ tickets: c.summary.array() });
const collection = slice.extend({
  total: z.number().int().nonnegative(),
  limit: z.number(),
  offset: z.number(),
});
const one = z.object({ ticket: c.detail }).transform((v) => v.ticket);
export function revision(row: c.Ticket) {
  return createHash('sha256')
    .update(
      JSON.stringify([
        row.id,
        row.updatedAt,
        row.status,
        row.priority,
        row.assignedTo,
        row.subscriberId,
      ]),
    )
    .digest('hex');
}
export function supportApi(
  origin: string,
  token: string,
  self: string,
  r: c.SupportRights,
  request: typeof fetch = fetch,
) {
  const send = privateRequest(origin, token, self, request);
  function authorize(t: c.Row, agent?: string) {
    ensure(t.subscriberId !== self && !!t.assignedTo === t.isAssigned);
    if (agent) ensure(t.assignedTo === agent);
    if (!r.supervisor) ensure(r.agent && t.assignedTo === self);
  }
  async function list(input: c.Filters) {
    const parsed = c.filters.safeParse(input);
    ensure(parsed.success, 400);
    const { view, page, agent, ...extra } = parsed.data;
    const mine = view === 'mine',
      assigned = mine ? self : agent;
    ensure(
      r.read && (mine ? r.agent : view === 'agent' ? r.supervisor : r.report),
      403,
    );
    const offset = (Number(page ?? 1) - 1) * size,
      limit = view === 'all' ? size : size + 1;
    const query = new URLSearchParams({
      ...extra,
      limit: String(limit),
      offset: String(offset),
    });
    const suffix =
      view === 'all' ? '' : assigned ? '/assigned/' + assigned : '/' + view;
    const path = root + suffix + '?' + query;
    const data =
      view === 'all' ? await send(path, collection) : await send(path, slice);
    const total = 'total' in data ? (data.total as number) : undefined;
    if ('offset' in data)
      ensure(
        data.offset === offset && 'limit' in data && data.limit === limit,
        502,
      );
    const rows = data.tickets.slice(0, size);
    // Supervisor reports can include their own complaints. Never open those as staff.
    const items = rows.filter((t) => t.subscriberId !== self);
    for (const ticket of items) authorize(ticket, assigned);
    return {
      items,
      hidden: rows.length !== items.length,
      total,
      more:
        total === undefined
          ? data.tickets.length > size
          : offset + size < total,
    };
  }
  async function detail(id: string) {
    ensure(r.read, 403);
    ensure(uuid.safeParse(id).success);
    const t = await send(root + '/' + id, one);
    ensure(id === t.id);
    authorize(t);
    return t;
  }
  async function lookup(value: string) {
    ensure(r.read, 403);
    const parsed = c.number.safeParse(value);
    ensure(parsed.success, 400);
    const t = await send(root + '/number/' + parsed.data, one);
    ensure(t.ticketNumber === parsed.data);
    authorize(t);
    return t.id;
  }
  async function workload(agent?: string) {
    ensure(r.read && (agent ? r.supervisor : r.agent), 403);
    const id = agent ?? self;
    ensure(uuid.safeParse(id).success, 400);
    const { workload } = await send(
      root + '/agent/' + id + '/workload',
      z.object({ workload: c.workload }),
    );
    ensure(workload.assignedTo === id);
    return workload;
  }
  async function statistics(input: unknown) {
    ensure(r.report, 403);
    const parsed = c.period.safeParse(input);
    ensure(parsed.success, 400);
    const params = new URLSearchParams(parsed.data);
    return (
      await send(
        root + '/statistics' + (params.size ? '?' + params : ''),
        z.object({ statistics: c.statistics }),
      )
    ).statistics;
  }
  async function files(t: c.Ticket) {
    ensure(r.read, 403);
    authorize(t);
    ensure(uuid.safeParse(t.id).success);
    return (
      await send(
        '/documents/request/support_ticket/' + t.id,
        z.object({ data: attachment.array() }),
      )
    ).data;
  }
  async function write(input: c.Command) {
    const parsed = c.command.safeParse(input);
    ensure(parsed.success, 400);
    const cmd = parsed.data;
    const t = await detail(cmd.id);
    ensure(cmd.revision === revision(t), 409);
    ensure(c.actions(r, self, t).includes(cmd.op), 403);
    const path = root + '/' + t.id;
    if (cmd.op === 'delete') {
      await send(path, z.undefined(), 'DELETE');
      return;
    }
    let body;
    if (cmd.op === 'assign') {
      ensure(
        cmd.assignedTo !== t.subscriberId && cmd.assignedTo !== t.assignedTo,
        409,
      );
      body = { assignedTo: cmd.assignedTo };
    } else if (cmd.op === 'priority') {
      ensure(cmd.priority !== t.priority, 400);
      body = { priority: cmd.priority };
    }
    const saved = await send(path + '/' + cmd.op, one, 'PATCH', body);
    ensure(
      saved.id === t.id &&
        saved.subscriberId === t.subscriberId &&
        saved.ticketNumber === t.ticketNumber,
    );
    authorize(saved);
    const status = {
      'start-progress': 'in_progress',
      resolve: 'resolved',
      close: 'closed',
      reopen: 'open',
      assign: t.status,
      priority: t.status,
    }[cmd.op];
    ensure(
      saved.status === status &&
        (saved.assignedTo ?? null) ===
          (cmd.op === 'assign' ? cmd.assignedTo : (t.assignedTo ?? null)) &&
        saved.priority === (cmd.op === 'priority' ? cmd.priority : t.priority),
      502,
    );
  }
  return { list, detail, lookup, workload, statistics, files, write };
}
