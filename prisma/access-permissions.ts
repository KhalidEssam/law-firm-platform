import { categoryGrants, permissions } from '../src/authorization/catalog';
export const accessPermissions = permissions.filter(
  (p) => p.category === 'access',
);
export const accessGrants = categoryGrants('access');
// Historical ACCESS-04 grants also covered provider permissions defined in the base catalog.
accessGrants.user.push(
  ...[
    'create:provider-profile',
    'update:provider-profile',
    'delete:provider-profile',
  ],
);
accessGrants.provider.push(
  ...[
    'create:provider-profile',
    'update:provider-profile',
    'delete:provider-profile',
    'create:provider-user',
    'update:provider-user',
    'delete:provider-user',
  ],
);
