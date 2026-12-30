import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { command } from './customer-mutations';
import { deploymentMode } from './session.config';
import { LegalServiceSubmissionService } from './legal-submissions';
const key = '12345678-1234-4123-8123-123456789abc';
const opinion = {
  subject: 'Test draft opinion',
  legalQuestion: 'Question '.repeat(9),
  backgroundContext: 'Background '.repeat(12),
  relevantFacts: 'Facts '.repeat(20),
  country: 'Egypt',
  opinionType: 'legal_analysis',
};
const items = [
  [
    'consult',
    {
      consultationType: 'general',
      subject: 'Private consultation',
      description: 'details '.repeat(9),
      confirm: 'yes',
    },
  ],
  [
    'litigation',
    {
      title: 'Private case',
      caseType: 'civil',
      description: 'details '.repeat(9),
    },
  ],
  ['draft', opinion],
  ['revise', { ...opinion, version: '1' }],
  ['submit', { version: '1' }],
  ['call', { purpose: 'Discuss a consultation', confirm: 'yes' }],
] as const;
describe('7I-E legal submissions', () => {
  it('requires local authenticated mutations', () => {
    const env = {
      TARGET_DEPLOYMENT_MODE: 'local-isolated',
      TARGET_SESSION_MODE: 'isolated',
      TARGET_ONBOARDING_MODE: 'local',
      TARGET_OTP_PROVIDER: 'local',
      TARGET_CUSTOMER_MODE: 'read-only',
      TARGET_CUSTOMER_MUTATIONS: 'local',
      TARGET_CUSTOMER_SUBMISSIONS: 'local',
    };
    expect(deploymentMode(env)).toBe('local-isolated');
    for (const extra of [
      { TARGET_CUSTOMER_MUTATIONS: 'disabled' },
      { TARGET_DEPLOYMENT_MODE: 'hosted-isolated' },
      { TARGET_CUSTOMER_SUBMISSIONS: 'true' },
    ])
      expect(() => deploymentMode({ ...env, ...extra })).toThrow();
  });
  it.each(items)('%s normalizes only permitted customer fields', (op, data) => {
    const parsed = command({ key, ...data }, op);
    expect(Object.keys(parsed.data).sort()).toEqual(Object.keys(data).sort());
    for (const field of [
      'subscriberId',
      'serviceId',
      'units',
      'membershipId',
      'price',
      'providerId',
      'status',
      'actualDuration',
      'scheduledAt',
      'workflowStatus',
      'fp',
    ])
      expect(() => command({ key, ...data, [field]: key }, op)).toThrow(
        BadRequestException,
      );
    for (const name of Object.keys(data))
      expect(() => command({ key, ...data, [name]: null }, op)).toThrow(
        BadRequestException,
      );
  });
  it.each([
    ['submit', { version: '0' }],
    ['call', { purpose: 'Please schedule', confirm: 'no' }],
    ['draft', { ...opinion, opinionType: 'invalid' }],
    ['revise', { ...opinion, version: '01' }],
    [
      'litigation',
      { title: 'Title', caseType: 'commercial', description: 'Short' },
    ],
  ])('refuses invalid %s', (op, data) =>
    expect(() => command({ key, ...data }, op)).toThrow(BadRequestException),
  );
  it('requires both read and create permissions before writing', () => {
    const service = new LegalServiceSubmissionService(
      {} as never,
      {} as never,
      {} as never,
    );
    for (const permissions of [['call:read'], ['call:create']]) {
      const req = {
        user: {
          kind: 'human',
          status: 'active',
          roles: ['user', 'subscriber'],
          permissions,
        },
      };
      expect(() => service.submit(req as never, {}, 'call')).toThrow(
        ForbiddenException,
      );
    }
  });
});
