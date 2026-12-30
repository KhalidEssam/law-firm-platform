// Node preloader for the isolated Playwright server. No outbound requests.
const key = 's'.repeat(43);
Object.assign(process.env, {
  TARGET_SESSION_MODE: 'isolated',
  TARGET_DEPLOYMENT_MODE: 'local-isolated',
  AUTH0_MODE: 'disabled',
  PUBLIC_CATALOG_PREVIEW: 'false',
  APP_BASE_URL: 'https://target-firm-staging.rwaq.app',
  API_ORIGIN: 'https://api-staging.rwaq.app',
  SESSION_API_ORIGIN: 'https://sessions-staging.rwaq.app',
  SESSION_BFF_KEY: key,
});
const createdAt = '2026-02-03T10:00:00.000Z';
globalThis.fetch = async () => {
  throw new Error('No unbound session transport');
};
const boundFetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : input);
  const headers = new Headers(init?.headers);
  if (
    url.origin !== process.env.SESSION_API_ORIGIN ||
    headers.get('x-session-client') !== 'd'.repeat(64) ||
    url.search ||
    init?.method !== 'GET' ||
    headers.get('x-session-bff') !== key ||
    headers.has('cookie')
  )
    throw new Error('Unexpected request');
  const token = headers.get('authorization');
  const granted = token === 'Bearer tf1_' + 'a'.repeat(43);
  if (token === 'Bearer tf1_' + 'e'.repeat(43))
    return new Response(null, { status: 503 });
  if (!granted && token !== 'Bearer tf1_' + 'b'.repeat(43))
    return new Response(null, { status: 401 });
  switch (url.pathname) {
    case '/sessions/current':
      return Response.json({
        status: 'active',
        roles: ['user'],
        permissions: granted ? ['read:support-tickets'] : [],
        capabilities: {
          ownTickets: granted,
          account: false,
          portal: false,
          work: false,
          admin: false,
        },
      });
    case '/sessions':
      return Response.json([
        {
          id: '528bb875-af43-4203-b5d8-db22a0695ab2',
          createdAt,
          lastActivityAt: createdAt,
          absoluteExpiresAt: '2027-02-03T10:00:00.000Z',
          current: true,
        },
      ]);
    case '/sessions/current/tickets':
      return Response.json([
        { ticketNumber: 'TKT-101', createdAt, status: 'in_progress' },
      ]);
    default:
      throw new Error('Operation outside the session pilot');
  }
};
globalThis[Symbol.for('__cloudflare-context__')] = {
  env: { SESSION_MTLS: { fetch: boundFetch } },
};
