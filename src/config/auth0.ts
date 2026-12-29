type Environment = NodeJS.ProcessEnv;

export function authIssuer(env: Environment = process.env): string {
  const raw = env.AUTH0_DOMAIN ?? '';
  const url = URL.canParse(raw) ? new URL(raw) : undefined;
  if (
    !url ||
    (raw !== url.origin && raw !== url.origin + '/') ||
    (url.protocol !== 'https:' &&
      !(
        env.NODE_ENV === 'test' &&
        url.protocol === 'http:' &&
        url.hostname === '127.0.0.1'
      ))
  ) {
    throw new Error('AUTH0_DOMAIN must be a single canonical HTTPS origin');
  }
  return url.origin + '/';
}

function clients(input: string | undefined) {
  if (!input) return [];
  const list = input.split(',').map((id) => id.trim());
  if (list.some((id) => !/^[a-zA-Z0-9_-]+$/.test(id)))
    throw new Error('Invalid Auth0 client list');
  return list;
}

export function managementConfig(env: Environment = process.env) {
  const issuer = authIssuer(env);
  const audience = env.AUTH0_MANAGEMENT_AUDIENCE;
  const clientId = env.AUTH0_CLIENT_ID;
  const clientSecret = env.AUTH0_CLIENT_SECRET;
  if (
    !audience ||
    audience !== issuer + 'api/v2/' ||
    !clientId?.trim() ||
    !clientSecret?.trim()
  )
    throw new Error('Management API configuration is incomplete');
  return { issuer, audience, clientId, clientSecret };
}

export function auth0Config(env: Environment = process.env) {
  const issuer = authIssuer(env);
  const audience = env.AUTH0_AUDIENCE;
  const humans = clients(env.AUTH0_ALLOWED_CLIENT_IDS);
  const services = clients(env.AUTH0_SERVICE_CLIENT_IDS);
  const reserved = [
    env.AUTH0_CLIENT_ID,
    env.AUTH0_RELINK_CLIENT_ID,
    env.AUTH0_REAUTH_CLIENT_ID,
  ];
  if (
    !humans.length ||
    humans.some((id) => services.includes(id)) ||
    [...humans, ...services].some((id) => reserved.includes(id))
  )
    throw new Error(
      'Separate delegated, service and privileged Auth0 client IDs are required',
    );
  if (
    !audience ||
    /\/api\/v2\/?$/.test(audience) ||
    /[\s,]/.test(audience) ||
    [issuer, issuer + 'userinfo', ...reserved, ...humans, ...services].includes(
      audience,
    )
  )
    throw new Error('AUTH0_AUDIENCE must identify the application API');
  if (env.AUTH0_MANAGEMENT_AUDIENCE || env.AUTH0_ROLE_WRITES_ENABLED === 'true')
    managementConfig(env);
  return {
    issuer,
    domain: issuer.slice(0, -1),
    audience,
    humans,
    services,
    jwksUri: issuer + '.well-known/jwks.json',
  };
}
