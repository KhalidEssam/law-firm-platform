import { setTimeout as sleep } from 'node:timers/promises';

export const tenant = 'rwaq.eu.auth0.com';
export const audience = 'urn:target-firm:api';
export const resource = 'resource-servers/6b33dcfa7536039d7eef1ef8';
export const testClient = 'qEb92rKOG00MvQixCYwXEhRFCuVQQV05';
const origin = 'https://' + tenant;
export const rights = [
  'read:resource_servers',
  'read:roles',
  'read:role_members',
  'read:group_roles',
  'read:client_grants',
  'update:resource_servers',
  'create:roles',
  'update:roles',
];

export type Request = (
  path: string,
  method?: 'POST' | 'PATCH',
  body?: unknown,
) => Promise<unknown>;
export function check(value: unknown, message: string): asserts value {
  if (!value) throw new Error(message);
}
export function object(value: unknown): Record<string, unknown> {
  check(
    value && typeof value === 'object' && !Array.isArray(value),
    'Invalid Auth0 response',
  );
  return value as Record<string, unknown>;
}
export function string(value: unknown) {
  check(
    typeof value === 'string' && value.trim().length,
    'Missing Auth0 field',
  );
  return value;
}
export function array(value: unknown): unknown[] {
  check(Array.isArray(value), 'Missing Auth0 collection');
  return value;
}

export async function connect(
  env: Record<string, string | undefined>,
  write: boolean,
  transport = fetch,
  pause: (ms: number) => Promise<void> = sleep,
): Promise<Request> {
  const client = string(env.AUTH0_CLIENT_ID);
  check(
    [tenant, origin, origin + '/'].includes(env.AUTH0_DOMAIN ?? '') &&
      client === env.AUTH0_PHASE4_EXPECTED_CLIENT &&
      /^[a-zA-Z0-9_-]+$/.test(client) &&
      ![
        testClient,
        'Z2eMkRcVxVeIfajZJnukNM6f4igwicB2',
        'wnhANeyKCqSEBZQKOtcBmW7wP8v24SOk',
        'D9R9kjJnyvwDE9jn9ZnoK2pNnXJOb82t',
      ].includes(client),
    'Expected dedicated development provisioning client',
  );
  const api = origin + '/api/v2/';
  const response = await transport(origin + '/oauth/token', {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(20000),
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      client_id: client,
      client_secret: string(env.AUTH0_CLIENT_SECRET),
      grant_type: 'client_credentials',
      audience: api,
      scope: rights.filter((r) => write || r.startsWith('read:')).join(' '),
    }),
  });
  check(
    response.ok,
    'Management authentication failed HTTP ' + response.status,
  );
  const auth = object(await response.json());
  const token = string(auth.access_token);
  const scopes = string(auth.scope).split(' ');
  check(
    scopes.every((s) => rights.includes(s)) &&
      rights.every(
        (s) => (!write && !s.startsWith('read:')) || scopes.includes(s),
      ),
    'Unexpected Management API grants',
  );
  return async (path, method, body) => {
    check(
      !method ||
        (write &&
          (method === 'PATCH'
            ? path === resource
            : path === 'roles' ||
              /^roles\/rol_[a-zA-Z0-9_-]+\/permissions$/.test(path))),
      'Forbidden provisioning operation',
    );
    check(
      /^(roles|client-grants|resource-servers)([/?]|$)/.test(path) &&
        !path.includes('..'),
      'Invalid Management API path',
    );
    for (let attempt = 0; ; attempt++) {
      const result = await transport(api + path, {
        method: method ?? 'GET',
        redirect: 'error',
        signal: AbortSignal.timeout(20000),
        headers: {
          Authorization: 'Bearer ' + token,
          'Content-Type': 'application/json',
        },
        body: method ? JSON.stringify(body) : undefined,
      });
      if (result.status === 429 && attempt < 4) {
        const reset =
          Number(result.headers.get('x-ratelimit-reset')) * 1000 - Date.now();
        const delay = Math.max(
          500 * 2 ** attempt,
          Number(result.headers.get('retry-after')) * 1000,
          reset + 150,
        );
        check(delay <= 60000, 'Auth0 rate limit. Replan later');
        await pause(delay);
        continue;
      }
      check(
        result.ok,
        (method ?? 'GET') + ' ' + path.split('?')[0] + ' HTTP ' + result.status,
      );
      if (result.status === 204) return;
      return (await result.json()) as unknown;
    }
  };
}

export async function pages(request: Request, path: string) {
  const rows: unknown[] = [];
  for (let page = 0; page < 20; page++) {
    const part = array(
      await request(
        path +
          (path.includes('?') ? '&' : '?') +
          'page=' +
          page +
          '&per_page=50',
      ),
    );
    check(part.length <= 50, 'Invalid Auth0 page');
    rows.push(...part);
    if (part.length < 50) return rows;
  }
  throw new Error('Cannot establish complete Auth0 inventory');
}
