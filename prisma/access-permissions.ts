const routing = [
  'routing:read',
  'routing:create',
  'routing:update',
  'routing:test',
  'routing:assign',
  'routing:reassign',
  'routing:statistics',
  'routing:workload',
  'service:read',
  'service:assign',
];
// Privileged operations are explicitly assigned. The general seed must not
// automatically give human administrators service-only verification rights.
export const accessGrants: Record<string, string[]> = {
  admin: routing,
  system_admin: [
    ...routing,
    'routing:activate',
    'routing:delete',
    'settle:invoices',
    'settle:transactions',
    'refund:transactions',
    'approve:refunds',
    'process:refunds',
    'recover:payment-methods',
    'read:reports',
    'read:financial-reports',
    'create:reports',
    'create:financial-reports',
    'delete:reports',
    'create:analytics',
    'read:analytics',
    'delete:analytics',
    'read:dashboard',
  ],
  system: [
    'routing:automate',
    'service:assign',
    'verify:payment-methods',
    'record:payment-methods',
  ],
  provider: ['read:dashboard'],
  provider_admin: ['read:dashboard'],
};
export const accessPermissions = [
  ...new Set(Object.values(accessGrants).flat()),
].map((name) => ({
  name,
  description: name.replace(':', ' ').replaceAll('-', ' '),
  category: 'access',
}));
