import { RequestMethod } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { ROLES_KEY } from './roles.decorator';
import { PERMISSIONS_KEY } from './permissions.decorator';

// Exact Nest templates, never request URLs or wildcard prefixes. The directory
// entries preserve existing behavior pending the separate ACCESS-04 review.
export const publicGroups = [
  {
    purpose: 'Paymob transaction notification',
    response: 'Receipt only',
    control: 'Test-only signed callback and independent inquiry',
    method: 'POST',
    paths: ['payments/webhooks/paymob'],
  },
  {
    purpose: 'Health probes',
    response: 'Service health',
    control: 'No configuration or secret values',
    paths: ['health', 'health/live', 'health/ready', 'metrics/health'],
  },
  {
    purpose: 'Identity return',
    response: 'Challenge callback or redirect',
    control: 'Validate challenge, state and expiry',
    paths: ['auth/identity/return', 'auth/identity/callback'],
  },
  {
    purpose: 'Login UI',
    response: 'Page, public client configuration and assets',
    control: 'No user data or client secrets',
    paths: [
      'account/login-methods',
      'account/login-methods/config',
      'account/login-methods/client.js',
      'account/login-methods/styles.css',
      'account/login-methods/auth0.js',
    ],
  },
  {
    purpose: 'Membership catalog',
    response: 'Tier and public service DTOs',
    control: 'Active tiers, relationships and services only',
    paths: [
      'memberships/tiers',
      'memberships/tiers/:id',
      'memberships/tiers/:tierId/services',
      'memberships/tiers/:tierId/services/:serviceId/quota',
    ],
  },
  {
    purpose: 'Directory',
    response: 'Provider directory',
    control: 'Approved active directory fields and bookable hours only',
    paths: [
      'provider-profiles',
      'provider-profiles/:id',
      ...['provider-services', 'provider-schedules'].flatMap((p) => [
        p + '/:id',
        p + '/provider/:providerId',
      ]),
    ],
  },
  {
    purpose: 'Specializations',
    response: 'Catalog and directory',
    control: 'Active catalog and verified credentials only',
    paths: [
      'specializations',
      'specializations/categories',
      'specializations/active',
      'specializations/category/:category',
      'specializations/:id',
      'provider-specializations',
      'provider-specializations/provider/:providerId',
      'provider-specializations/provider/:providerId/expertise',
      'provider-specializations/provider/:providerId/certified',
      'provider-specializations/specialization/:specializationId/top-providers',
      'provider-specializations/specialization/:specializationId/count',
      'provider-specializations/:id',
    ],
  },
  {
    purpose: 'Registration availability',
    response: 'Availability boolean',
    control: 'Throttled lookup',
    method: 'POST',
    paths: ['users/check-email', 'users/check-username'],
  },
];
export const approvedPublicRoutes = publicGroups.flatMap((group) =>
  group.paths.map((path) => (group.method ?? 'GET') + ' /' + path),
);
export function publicRoute(
  controller: object,
  handler: object,
): string | undefined {
  for (const target of [controller, handler]) {
    if (
      Reflect.hasMetadata(ROLES_KEY, target) ||
      Reflect.hasMetadata(PERMISSIONS_KEY, target)
    )
      return;
  }
  const prefix: unknown = Reflect.getMetadata(PATH_METADATA, controller),
    path: unknown = Reflect.getMetadata(PATH_METADATA, handler);
  if (typeof prefix !== 'string' || typeof path !== 'string') return;
  const verb =
    RequestMethod[Reflect.getMetadata(METHOD_METADATA, handler) as number];
  const key =
    verb + ' /' + [prefix, path].filter((p) => p && p !== '/').join('/');
  return approvedPublicRoutes.includes(key) ? key : undefined;
}
