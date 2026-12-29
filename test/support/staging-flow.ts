import { origin } from './staging-plan';

export function parseCallback(path: string, state: string) {
  if (!path.startsWith('/callback?')) return;
  const url = new URL(origin + path);
  const params = url.searchParams;
  if (
    url.hash ||
    params.getAll('state').length !== 1 ||
    params.get('state') !== state
  )
    return;
  if (params.has('error')) return null;
  if (params.getAll('code').length !== 1 || !params.get('code')) return;
  return url;
}

type Exchange = { access_token: string; refresh_token?: string };

// Always retire the latest credential, including when a contract assertion fails.
// The second exchange happens only after the local assignment has been revoked.
export async function withRotation(
  first: Exchange,
  exchange: (token: string) => Promise<Exchange>,
  verify: (
    renewed: string,
    afterRevocation: () => Promise<string>,
  ) => Promise<void>,
  revoke: (token: string) => Promise<void>,
) {
  let current = first.refresh_token;
  if (!current) throw new Error('Missing refresh token');
  async function rotate() {
    if (!current) throw new Error('Missing refresh token');
    const next = await exchange(current);
    if (!next.refresh_token || next.refresh_token === current)
      throw new Error('Refresh rotation required');
    current = next.refresh_token;
    return 'Bearer ' + next.access_token;
  }
  try {
    await verify(await rotate(), rotate);
  } finally {
    await revoke(current);
  }
}
