import { z } from 'zod';
import type { Outcome } from '../auth/account';
import { collections, statuses, type Kind, type Operation } from './access';
import { owned, recordSchema, type Matter } from './records';
export const limit = 10;
export type Queue = { items: Matter[]; total?: number; more: boolean };
const calls = z.object({
  callRequests: z.array(
    z.object({
      id: z.uuid(),
      requestNumber: z.string(),
      status: z.string(),
      createdAt: z.iso.datetime(),
      scheduledAt: z.iso.datetime().nullish(),
      scheduledDuration: z.number().nullish(),
      subscriberId: z.string().optional(),
    }),
  ),
});
const pageSchema = z.object({
  data: z.array(recordSchema),
  pagination: z.object({ total: z.number().int().nonnegative() }),
});
const minutes = z.object({
  summary: z.object({
    totalMinutes: z.number().nonnegative(),
    billableMinutes: z.number().nonnegative(),
  }),
});
const fail = (status: number) => ({ ok: false as const, status });
export function portalApi(
  origin: string,
  token: string,
  user: string,
  request: typeof fetch = fetch,
) {
  const subscriber = '/call-requests/subscriber/' + user;
  async function send(
    path: string,
    method = 'GET',
    body?: object,
  ): Promise<Outcome<unknown>> {
    if (!z.uuid().safeParse(user).success) return fail(403);
    try {
      const res = await request(origin + path, {
        method,
        cache: 'no-store',
        redirect: 'error',
        signal: AbortSignal.timeout(8000),
        headers: {
          Accept: 'application/json',
          Authorization: 'Bearer ' + token,
          ...(body ? { 'Content-Type': 'application/json' } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
      });
      if (!res.ok) return fail(res.status);
      return { ok: true, data: await res.json() };
    } catch {
      return fail(503);
    }
  }
  async function list(k: Kind, page = 1, status = ''): Promise<Outcome<Queue>> {
    if (
      !Number.isInteger(page) ||
      page < 1 ||
      page > 100000 ||
      (status && (!statuses[k].includes(status) || k === 'calls'))
    )
      return fail(400);
    if (k === 'calls') {
      // History contains summaries without owner IDs. Only use the verified self URL.
      const res = await send(
        subscriber + '?limit=' + (limit + 1) + '&offset=' + (page - 1) * limit,
      );
      if (!res.ok) return res;
      const parsed = calls.safeParse(res.data);
      if (
        !parsed.success ||
        parsed.data.callRequests.some(
          (r) => r.subscriberId !== undefined && r.subscriberId !== user,
        )
      )
        return fail(502);
      const items = parsed.data.callRequests;
      return {
        ok: true,
        data: { items: items.slice(0, limit), more: items.length > limit },
      };
    }
    const suffix = {
      consultations: '/my/consultations',
      opinions: '/my-requests',
      litigation: '/my-cases',
    }[k];
    const res = await send(
      collections[k] +
        suffix +
        '?page=' +
        page +
        '&limit=' +
        limit +
        (status ? '&status=' + status : ''),
    );
    if (!res.ok) return res;
    const parsed = pageSchema.safeParse(res.data);
    if (!parsed.success || parsed.data.data.some((r) => !owned(k, user, r)))
      return fail(502);
    const {
      data: items,
      pagination: { total },
    } = parsed.data;
    return { ok: true, data: { items, total, more: page * limit < total } };
  }
  async function record(
    k: Kind,
    id?: string,
    op?: Operation,
    body?: object,
  ): Promise<Outcome<Matter>> {
    if ((id && !z.uuid().safeParse(id).success) || !id !== (op === 'create'))
      return fail(400);
    const [method, suffix] = !op
      ? ['GET', '']
      : op === 'cancel'
        ? k === 'calls'
          ? ['DELETE', '']
          : [k === 'consultations' ? 'PUT' : 'POST', '/cancel']
        : op === 'edit'
          ? ['PUT', '']
          : [
              'POST',
              {
                create: '',
                submit: '/submit',
                message: '/messages',
                rate: '/rating',
                dispute: '/dispute',
                accept: '/accept-quote',
                reschedule: '/reschedule',
              }[op],
            ];
    const res = await send(
      collections[k] + (id ? '/' + id : '') + suffix,
      method,
      body,
    );
    if (!res.ok) return res;
    const raw =
      k === 'calls'
        ? z.object({ callRequest: recordSchema }).safeParse(res.data).data
            ?.callRequest
        : res.data;
    const parsed = recordSchema.safeParse(raw);
    if (!parsed.success || !owned(k, user, parsed.data, id)) return fail(404);
    return { ok: true, data: parsed.data };
  }
  return {
    list,
    detail: (k: Kind, id: string) => record(k, id),
    async write(
      k: Kind,
      op: Operation,
      id?: string,
      body?: object,
    ): Promise<Outcome<string>> {
      if (op === 'message' || op === 'rate') {
        if (k !== 'consultations' || !id || !z.uuid().safeParse(id).success)
          return fail(400);
        const res = await send(
          collections[k] + '/' + id + (op === 'rate' ? '/rating' : '/messages'),
          'POST',
          body,
        );
        if (!res.ok) return res;
        const receipt = z.object({
          id: z.string().min(1),
          consultationId: z.literal(id),
        });
        const schema =
          op === 'rate'
            ? receipt.extend({
                subscriberId: z.literal(user),
                rating: z.number().int().min(1).max(5),
              })
            : receipt.extend({
                senderId: z.literal(user),
                sentAt: z.iso.datetime(),
              });
        return schema.safeParse(res.data).success
          ? { ok: true, data: id }
          : fail(502);
      }
      const res = await record(k, id, op, body);
      return res.ok ? { ok: true, data: res.data.id } : res;
    },
    async attachments(k: 'opinions' | 'litigation', record: Matter) {
      if (!owned(k, user, record) || !z.uuid().safeParse(record.id).success)
        return fail(404);
      const type = k === 'opinions' ? 'legal_opinion' : 'litigation_case';
      const res = await send('/documents/request/' + type + '/' + record.id);
      if (!res.ok) return res;
      const parsed = z
        .object({
          data: z.array(
            z.object({
              fileName: z.string(),
              isVerified: z.boolean(),
              uploadedAt: z.iso.datetime(),
            }),
          ),
        })
        .safeParse(res.data);
      return parsed.success
        ? { ok: true as const, data: parsed.data.data }
        : fail(502);
    },
    async minutes() {
      const end = Date.now();
      const range = new URLSearchParams({
        startDate: new Date(end - 30 * 86400000).toISOString(),
        endDate: new Date(end).toISOString(),
      });
      const res = await send(subscriber + '/minutes?' + range);
      if (!res.ok) return res;
      const parsed = minutes.safeParse(res.data);
      return parsed.success
        ? { ok: true as const, data: parsed.data.summary }
        : fail(502);
    },
  };
}
