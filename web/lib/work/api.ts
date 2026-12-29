import { z } from 'zod';
import { collections, statuses, type Kind } from '../portal/access';
import { recordSchema, type Matter } from '../portal/records';
import { limit, type Queue } from '../portal/api';
import { ensure, privateRequest } from '../records/api';
import { attachment } from '../records/contracts';
import { choices, expected, readable, revision } from './access';
import { payload, slot, type Command } from './commands';

const pageSchema = z.object({
  data: recordSchema.array(),
  pagination: z.object({ total: z.number().int().nonnegative() }),
});
const call = z
  .object({ callRequest: recordSchema })
  .transform((v) => v.callRequest);
const summary = recordSchema.pick({
  id: true,
  requestNumber: true,
  createdAt: true,
  status: true,
  scheduledAt: true,
  scheduledDuration: true,
  subscriberId: true,
  assignedProviderId: true,
});
const calls = z.object({ callRequests: summary.array() });

export function workApi(
  origin: string,
  token: string,
  user: string,
  grants: string[],
  request: typeof fetch = fetch,
) {
  const send = privateRequest(origin, token, user, request);
  const provider = collections.calls + '/provider/' + user;
  function verified(k: Kind, r: Matter, id?: string) {
    const owner = k === 'opinions' ? r.clientId : r.subscriberId;
    const assigned =
      k === 'opinions' ? r.assignedLawyerId : r.assignedProviderId;
    const ref =
      k === 'opinions'
        ? r.opinionNumber
        : k === 'litigation'
          ? r.caseNumber
          : r.requestNumber;
    ensure(
      (!id || id === r.id) &&
        ref &&
        assigned === user &&
        owner &&
        owner !== user,
    );
    return r;
  }
  async function list(
    k: Kind,
    page = 1,
    status = '',
    upcoming = false,
  ): Promise<Queue> {
    ensure(readable(grants, k), 403);
    ensure(Number.isInteger(page) && page >= 1 && page <= 10000, 400);
    ensure(!status || (k !== 'calls' && statuses[k].includes(status)), 400);
    if (k === 'calls') {
      // The provider endpoint intentionally omits participant IDs from summaries.
      const { callRequests: rows } = await send(
        provider +
          (upcoming ? '/upcoming' : '') +
          '?limit=' +
          (limit + 1) +
          '&offset=' +
          (page - 1) * limit,
        calls,
      );
      for (const r of rows)
        ensure(
          r.requestNumber &&
            (r.assignedProviderId === undefined ||
              r.assignedProviderId === user) &&
            r.subscriberId !== user &&
            (!upcoming || r.scheduledAt),
        );
      return { items: rows.slice(0, limit), more: rows.length > limit };
    }
    const path =
      collections[k] +
      (k === 'consultations' ? '/assigned/me' : '/my-assignments');
    const { data, pagination } = await send(
      path +
        '?page=' +
        page +
        '&limit=' +
        limit +
        (status ? '&status=' + status : ''),
      pageSchema,
    );
    return {
      items: data.map((r) => verified(k, r)),
      total: pagination.total,
      more: page * limit < pagination.total,
    };
  }
  async function detail(k: Kind, id: string) {
    ensure(z.uuid().safeParse(id).success);
    // Require current access to the professional queue even for direct links.
    await list(k);
    return verified(
      k,
      await send(
        collections[k] + '/' + id,
        k === 'calls' ? call : recordSchema,
      ),
      id,
    );
  }
  async function files(k: Kind, record: Matter) {
    ensure(
      readable(grants, k) && (k === 'opinions' || k === 'litigation'),
      403,
    );
    const { id } = verified(k, record);
    ensure(z.uuid().safeParse(id).success);
    const parent = k === 'opinions' ? 'legal_opinion' : 'litigation_case';
    return (
      await send(
        '/documents/request/' + parent + '/' + id,
        z.object({ data: attachment.array() }),
      )
    ).data;
  }
  async function availability(input: unknown) {
    const parsed = slot.safeParse(input);
    ensure(parsed.success, 400);
    await list('calls');
    const { scheduledAt, durationMinutes } = parsed.data;
    const params = new URLSearchParams({
      scheduledAt,
      durationMinutes: String(durationMinutes),
    });
    const result = await send(
      provider + '/availability?' + params,
      z.object({ isAvailable: z.boolean() }),
    );
    return { ...parsed.data, ...result };
  }
  async function write(cmd: Command) {
    const { task, kind: k, id } = cmd;
    const body = payload(cmd);
    ensure(body.success, 400);
    const r = await detail(k, id);
    ensure(cmd.revision === revision(r), 409);
    ensure(choices(k, r, grants).includes(task), 403);
    const path = collections[k] + '/' + id + '/' + task;
    if (task === 'messages') {
      await send(
        path,
        z.object({
          id: z.string().min(1),
          consultationId: z.literal(id),
          senderId: z.literal(user),
          sentAt: z.iso.datetime(),
          message: z.literal(cmd.fields.message.trim()),
        }),
        'POST',
        body.data,
      );
      return;
    }
    const method =
      k === 'consultations' ? 'PUT' : task === 'call-link' ? 'PATCH' : 'POST';
    const data =
      k === 'calls' || Object.keys(body.data).length ? body.data : undefined;
    const saved = verified(
      k,
      await send(path, k === 'calls' ? call : recordSchema, method, data),
      id,
    );
    ensure(saved.status === expected(task, r.status), 502);
    if (task === 'send-quote')
      ensure(
        saved.quoteVersion === r.quoteVersion! + 1 &&
          saved.quoteAmount?.currency === cmd.fields.currency &&
          Number(saved.quoteAmount?.amount) === Number(cmd.fields.amount),
        502,
      );
    if (task === 'submit-for-review')
      ensure(saved.draftVersion === (r.draftVersion ?? 0) + 1, 502);
  }
  return { list, detail, files, availability, write };
}
