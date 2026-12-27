import { ServiceUnavailableException } from '@nestjs/common';
import { Auth0SessionRevoker } from './auth0-session-revoker';

describe('Auth0SessionRevoker', () => {
  const issuer = 'https://tenant.invalid/';
  const original = process.env;
  const adapter = new Auth0SessionRevoker();
  const token = () => Response.json({ access_token: 'management-token' });
  const accepted = () => new Response(null, { status: 202 });

  beforeEach(() => {
    process.env = {
      ...original,
      AUTH0_DOMAIN: issuer,
      AUTH0_MANAGEMENT_AUDIENCE: issuer + 'api/v2/',
      AUTH0_RELINK_CLIENT_ID: 'dedicated',
      AUTH0_RELINK_CLIENT_SECRET: 'test-only',
      AUTH0_CLIENT_ID: 'normal',
      AUTH0_REAUTH_CLIENT_ID: 'step-up',
    };
  });
  afterEach(() => {
    process.env = original;
    jest.restoreAllMocks();
  });

  it('restricts revocation to the configured issuer and a separate management client', async () => {
    const remote = jest
      .spyOn(globalThis, 'fetch')
      .mockRejectedValue(new Error('unexpected fetch'));
    await expect(
      adapter.revoke('https://other.invalid/', 'apple|123'),
    ).rejects.toThrow(ServiceUnavailableException);
    for (const id of ['normal', 'step-up', '']) {
      process.env.AUTH0_RELINK_CLIENT_ID = id;
      expect(() => adapter.assertConfigured(issuer)).toThrow(
        ServiceUnavailableException,
      );
    }
    expect(remote).not.toHaveBeenCalled();
  });

  it('requests both revocations with the exact encoded subject, scoped credentials, timeouts and no redirects', async () => {
    const remote = jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(token())
      .mockResolvedValue(accepted());
    await adapter.revoke(issuer, 'apple|one/two');
    expect(
      remote.mock.calls.map(([url, opts]) => [
        url,
        opts?.method,
        opts?.redirect,
      ]),
    ).toEqual([
      [issuer + 'oauth/token', 'POST', 'error'],
      [issuer + 'api/v2/users/apple%7Cone%2Ftwo/sessions', 'DELETE', 'error'],
      [
        issuer + 'api/v2/users/apple%7Cone%2Ftwo/refresh-tokens',
        'DELETE',
        'error',
      ],
    ]);
    expect(remote.mock.calls[0][1]?.body).toContain(
      'delete:sessions delete:refresh_tokens',
    );
    for (const [, opts] of remote.mock.calls.slice(1)) {
      expect(opts?.headers).toEqual({
        Authorization: 'Bearer management-token',
      });
      expect(opts?.signal).toBeDefined();
      expect(opts?.body).toBeUndefined();
    }
  });

  it.each([0, 1, 2])('fails closed if request %i fails', async (index) => {
    const remote = jest.spyOn(globalThis, 'fetch');
    if (index >= 1) remote.mockResolvedValueOnce(token());
    if (index >= 2) remote.mockResolvedValueOnce(accepted());
    remote.mockResolvedValue(new Response('private details', { status: 403 }));
    await expect(adapter.revoke(issuer, 'auth0|test')).rejects.toThrow(
      /^((Management authentication)|(Session revocation)) failed$/,
    );
    expect(remote).toHaveBeenCalledTimes(index + 1);
  });

  it('never uses an empty management token', async () => {
    const remote = jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(Response.json({}));
    await expect(adapter.revoke(issuer, 'auth0|test')).rejects.toThrow(
      'Management authentication failed',
    );
    expect(remote).toHaveBeenCalledTimes(1);
  });
});
