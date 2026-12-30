import { available } from '../portal/access';
export const types = [
  'consultation',
  'legal_opinion',
  'litigation',
  'call',
  'service',
] as const;
export const reports = [
  'operational',
  'performance',
  'financial',
  'compliance',
] as const;
export const sections = [
  'routing',
  'templates',
  'notifications/send',
  'requests',
  'assignments',
  'users',
  'roles',
  'providers',
  'specializations',
  'memberships',
  'tiers',
  'billing',
  'refunds',
  'disputes',
  'sla',
  'reports',
  'analytics',
  'blog',
] as const;
export type Section = (typeof sections)[number];
export function adminGrants(raw: unknown, permissions: unknown) {
  const roles = available(raw).map((r) => r.replaceAll('_', ' ')),
    grants = available(permissions);
  const role = (r: string) => roles.includes(r),
    has = (p: string) => grants.includes(p);
  const sys = role('system admin'),
    admin = role('admin'),
    platform = role('platform'),
    publisher = sys || admin,
    staff = sys || platform,
    director = sys || role('platform admin'),
    manager = director || role('manager');
  const rights = new Set<string>();
  allow(publisher, 'blog');
  allow(sys, 'blog:publish', 'blog:delete');
  function allow(condition: boolean, ...keys: string[]) {
    if (condition) keys.forEach((k) => rights.add(k));
  }
  for (const [area, prefix] of [
    ['routing', 'routing:'],
    ['templates', 'template:'],
  ]) {
    for (const op of [
      'read',
      'create',
      ...(area === 'routing' ? ['test', 'statistics'] : []),
    ])
      allow(publisher && has(prefix + op), area, prefix + op);
    for (const op of [
      'update',
      'activate',
      'delete',
      ...(area === 'templates' ? ['render'] : []),
    ])
      allow(
        rights.has(prefix + 'read') &&
          has(prefix + op) &&
          (!['activate', 'delete'].includes(op) || sys),
        prefix + op,
      );
  }
  for (const key of ['notification:send', 'notification:send-templated'])
    allow(publisher && has(key), 'notifications/send', key);
  const features = ['consultation', 'opinion', 'case', 'call', 'service'];
  allow(
    publisher &&
      has('routing:workload') &&
      features.every((f) => has(f + ':read')),
    'assignments',
    'workload',
  );
  types.forEach((type, i) => {
    const eligible = [
        admin,
        admin,
        admin || platform,
        admin || staff,
        publisher,
      ][i],
      prefix = features[i] + ':';
    allow(
      i < 4 && eligible && has(prefix + 'read'),
      'requests',
      'read:' + type,
    );
    for (const op of ['assign', 'reassign'])
      allow(
        publisher && eligible && has(prefix + 'assign') && has('routing:' + op),
        'assignments',
        op + ':' + type,
      );
    allow(
      rights.has('read:' + type) && has(prefix + 'assign'),
      'direct:' + type,
    );
  });
  allow(staff && has('read:users'), 'users');
  allow(sys && has('read:users'), 'listUsers');
  allow(admin && has('read:users'), 'roles');
  allow(
    director &&
      (has('approve:provider-profile') || has('reject:provider-profile')),
    'providers',
  );
  allow(admin, 'specializations');
  for (const op of ['create', 'update', 'delete'])
    allow(admin && has('specializations:' + op), 'specializations:' + op);
  allow(staff && has('read:memberships'), 'memberships');
  allow(staff && has('read:statistics'), 'memberships', 'memberStats');
  allow(staff && has('read:memberships'), 'memberList');
  allow(staff, 'tiers', 'sla');
  allow(sys && has('manage:sla'), 'manage:sla');
  for (const resource of ['invoices', 'transactions', 'refunds', 'disputes'])
    allow(
      staff && has('read:' + resource),
      ['invoices', 'transactions'].includes(resource) ? 'billing' : resource,
      'read:' + resource,
    );
  allow(rights.has('refunds') && has('approve:refunds'), 'approve:refunds');
  allow(rights.has('disputes') && has('update:disputes'), 'update:disputes');
  allow(manager && has('read:analytics'), 'analytics');
  allow(
    rights.has('analytics') && has('read:dashboard') && has('read:reports'),
    'dashboard',
  );
  for (const type of reports) {
    const financial = type === 'financial',
      compliance = type === 'compliance';
    const read =
      has('read:reports') &&
      (financial
        ? (director || role('finance admin')) && has('read:financial-reports')
        : compliance
          ? director
          : manager || role('finance admin'));
    allow(read, 'reports', 'report:' + type);
    allow(read && director && has('delete:reports'), 'deleteReport:' + type);
    allow(
      financial
        ? read && has('create:financial-reports')
        : has('create:reports') &&
            (compliance ? director || role('compliance officer') : manager),
      'reports',
      'generate:' + type,
    );
  }
  return [...rights];
}
