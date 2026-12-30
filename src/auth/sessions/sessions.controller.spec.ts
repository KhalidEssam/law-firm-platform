import type { AuthenticatedUser } from '../types/authenticated-user.types';
import { sessionCapabilities } from './sessions.controller';

const actor: AuthenticatedUser = {
  userId: 'local',
  sub: 'fixture',
  issuer: 'https://issuer.invalid/',
  kind: 'human',
  status: 'active',
  roles: ['user'],
  permissions: ['read:support-tickets'],
};

describe('Phase 7D isolated capabilities', () => {
  it('exposes just the owner read for an eligible customer', () => {
    expect(
      sessionCapabilities({
        ...actor,
        roles: ['user', 'client', 'subscriber'],
      }),
    ).toEqual({
      ownTickets: true,
      account: false,
      portal: false,
      work: false,
      admin: false,
    });
  });
  it.each<Partial<AuthenticatedUser>>([
    { roles: ['user', 'admin'] },
    { roles: ['user', 'support-agent'] },
    { roles: ['client'] },
    { roles: [] },
    { permissions: [] },
    { kind: 'service' },
    { status: 'pending' },
  ])(
    'keeps private workspaces and the ticket pilot closed for %j',
    (overrides) => {
      expect(
        Object.values(sessionCapabilities({ ...actor, ...overrides })),
      ).not.toContain(true);
    },
  );
});
