import { validate } from './env.validation';

const required = {
  AUTH0_DOMAIN: 'https://stage.eu.auth0.com',
  AUTH0_AUDIENCE: 'urn:target-firm:api',
  AUTH0_ALLOWED_CLIENT_IDS: 'preview',
  DATABASE_URL: 'postgresql://db:5432/target_staging',
};

describe('environment validation before Nest bootstrap', () => {
  it('converts numeric strings supplied by the container runtime', () => {
    expect(
      validate({ ...required, PORT: '3000', MAIL_PORT: '465' }),
    ).toMatchObject({
      PORT: 3000,
      MAIL_PORT: 465,
    });
  });

  it.each(['0', '65536', 'invalid'])('rejects PORT %s', (PORT) => {
    expect(() => validate({ ...required, PORT })).toThrow(/PORT/);
  });
});
