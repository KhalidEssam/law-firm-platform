const expertise = [
  'provider-specializations:create',
  'provider-specializations:update',
  'provider-specializations:delete',
  'read:provider-user',
];
const catalog = [
  'specializations:create',
  'specializations:update',
  'specializations:delete',
];
const review = ['provider-specializations:verify'];
const notifications = [
  'notification:send',
  'notification:send-templated',
  'template:read',
  'template:create',
  'template:update',
  'template:render',
];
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
  user: [
    'documents:delete-own',
    'documents:restore-own',
    'create:provider-profile',
    'update:provider-profile',
    'delete:provider-profile',
  ],
  admin: [
    ...routing,
    ...notifications,
    ...catalog,
    'documents:delete',
    'documents:restore',
    'documents:delete-bulk',
    'consultation:manage-documents',
    'service:manage-documents',
  ],
  platform_admin: [...review],
  system_admin: [
    ...review,
    ...catalog,
    ...notifications,
    'template:activate',
    'template:delete',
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
    'provider-specializations:record-case',
    'notification:dispatch',
    'routing:automate',
    'service:assign',
    'verify:payment-methods',
    'record:payment-methods',
  ],
  provider: [
    'service:read-documents',
    'service:upload-documents',
    'create:provider-profile',
    'update:provider-profile',
    'delete:provider-profile',
    ...expertise,
    'create:provider-user',
    'update:provider-user',
    'delete:provider-user',
    'read:dashboard',
  ],
  provider_admin: [...expertise, 'read:dashboard'],
};
export const accessPermissions = [
  ...new Set(Object.values(accessGrants).flat()),
]
  .filter(
    (name) => !/^(create|update|delete):provider-(profile|user)$/.test(name),
  )
  .map((name) => ({
    name,
    description: name.replace(':', ' ').replaceAll('-', ' '),
    category: 'access',
  }));
