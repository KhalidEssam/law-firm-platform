// Privileged operations are explicitly assigned. The general seed must not
// automatically give human administrators service-only verification rights.
export const accessGrants: Record<string, string[]> = {
  system_admin: [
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
  system: ['verify:payment-methods', 'record:payment-methods'],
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
