import { expect, type Page } from '@playwright/test';

export const app = 'http://127.0.0.1:3123';

export async function login(page: Page, scenario = 'user', origin = app) {
  await page.route('https://issuer.invalid/**', async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === '/v2/logout') {
      expect(url.searchParams.get('returnTo')).toBe(origin);
      expect(url.searchParams.has('id_token_hint')).toBeFalsy();
      return route.fulfill({
        status: 302,
        headers: { location: origin + '/' },
      });
    }
    const params = url.searchParams;
    expect(params.get('audience')).toBe(origin === app ? 'fixture-api' : null);
    expect(params.get('code_challenge_method')).toBe('S256');
    expect(params.get('redirect_uri')).toBe(origin + '/auth/callback');
    expect(params.get('nonce')).toBeTruthy();
    const code = Buffer.from(
      JSON.stringify({
        scenario,
        nonce: params.get('nonce'),
        challenge: params.get('code_challenge'),
      }),
    ).toString('base64url');
    const cb = new URL('/auth/callback', origin);
    cb.searchParams.set('code', code);
    cb.searchParams.set('state', params.get('state')!);
    await route.fulfill({ status: 302, headers: { location: cb.href } });
  });
  await page.goto('/sign-in?service=calls&returnTo=https://example.invalid');
  // This navigation waits for the issuer, callback and final page redirects.
  await page
    .getByRole('link', { name: 'Continue to sign in' })
    .click({ timeout: 15_000 });
}
