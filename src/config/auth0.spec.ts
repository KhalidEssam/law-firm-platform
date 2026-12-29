import { auth0Config } from './auth0';
const base = {
  AUTH0_DOMAIN: 'https://stage.eu.auth0.com/',
  AUTH0_ALLOWED_CLIENT_IDS: 'spa,web',
  AUTH0_SERVICE_CLIENT_IDS: 'worker',
  AUTH0_CLIENT_ID: 'management',
  AUTH0_REAUTH_CLIENT_ID: 'step-up',
  AUTH0_AUDIENCE: 'urn:target-firm:api',
};
describe('Auth0 runtime separation', () => {
  it('derives the signing endpoint from one canonical issuer', () => {
    expect(auth0Config(base)).toMatchObject({
      issuer: base.AUTH0_DOMAIN,
      jwksUri: base.AUTH0_DOMAIN + '.well-known/jwks.json',
      humans: ['spa', 'web'],
      services: ['worker'],
    });
  });
  it.each([
    { AUTH0_DOMAIN: 'http://stage.eu.auth0.com' },
    { AUTH0_DOMAIN: 'https://user@stage.eu.auth0.com' },
    { AUTH0_DOMAIN: 'https://stage.eu.auth0.com/path' },
    { AUTH0_ALLOWED_CLIENT_IDS: '' },
    { AUTH0_ALLOWED_CLIENT_IDS: '*' },
    { AUTH0_ALLOWED_CLIENT_IDS: 'management' },
    { AUTH0_ALLOWED_CLIENT_IDS: 'worker' },
    { AUTH0_SERVICE_CLIENT_IDS: 'step-up' },
    { AUTH0_AUDIENCE: 'spa' },
    { AUTH0_AUDIENCE: 'https://other.eu.auth0.com/api/v2/' },
    { AUTH0_AUDIENCE: base.AUTH0_DOMAIN + 'api/v2/' },
    {
      AUTH0_MANAGEMENT_AUDIENCE: 'urn:target-firm:api',
      AUTH0_CLIENT_SECRET: 'test',
    },
    { AUTH0_ROLE_WRITES_ENABLED: 'true' },
  ])('rejects unsafe configuration %#', (change) =>
    expect(() => auth0Config({ ...base, ...change })).toThrow(),
  );
});
