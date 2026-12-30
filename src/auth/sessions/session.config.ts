import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { UnauthorizedException } from '@nestjs/common';
import { auth0Config } from '../../config/auth0';

// Decide once, before Nest builds the module graph. No runtime downgrade.
export const sessionMode = process.env.TARGET_SESSION_MODE === 'isolated';
export const enrollmentMode = process.env.TARGET_ONBOARDING_MODE === 'local';
export const customerMode = process.env.TARGET_CUSTOMER_MODE === 'read-only';
export const mutationMode = process.env.TARGET_CUSTOMER_MUTATIONS === 'local';
export const submissionMode =
  process.env.TARGET_CUSTOMER_SUBMISSIONS === 'local';
// Hosted is an offline plan only. No combination of runtime flags enables it.
export function deploymentMode(env: NodeJS.ProcessEnv) {
  const mode = env.TARGET_DEPLOYMENT_MODE ?? 'disabled';
  const sessions = env.TARGET_SESSION_MODE ?? 'disabled';
  const onboarding = env.TARGET_ONBOARDING_MODE ?? 'disabled';
  const submissions = env.TARGET_CUSTOMER_SUBMISSIONS ?? 'disabled';
  const mutations = env.TARGET_CUSTOMER_MUTATIONS ?? 'disabled';
  const customer = env.TARGET_CUSTOMER_MODE ?? 'disabled';
  if (
    !['disabled', 'local'].includes(submissions) ||
    (submissions === 'local' && mutations !== 'local') ||
    !['disabled', 'local'].includes(mutations) ||
    (mutations === 'local' && customer !== 'read-only') ||
    !['disabled', 'read-only'].includes(customer) ||
    (customer === 'read-only' &&
      (mode !== 'local-isolated' || onboarding !== 'local')) ||
    ![
      'disabled',
      'public-preview',
      'local-isolated',
      'hosted-isolated',
    ].includes(mode) ||
    mode === 'hosted-isolated' ||
    sessions !== (mode === 'local-isolated' ? 'isolated' : 'disabled') ||
    !['local', 'disabled'].includes(onboarding) ||
    (onboarding === 'local' && mode !== 'local-isolated') ||
    (onboarding === 'disabled' && !!env.LOCAL_OTP_SECRET) ||
    (env.TARGET_OTP_PROVIDER ?? 'disabled') !==
      (onboarding === 'local' ? 'local' : 'disabled') ||
    (mode === 'local-isolated' && env.PUBLIC_CATALOG_PREVIEW === 'true') ||
    (mode === 'public-preview' &&
      (env.AUTH0_ROLE_WRITES_ENABLED === 'true' ||
        env.SCHEDULED_JOBS_ENABLED === 'true'))
  )
    throw new Error(
      'Inconsistent deployment mode or hosted activation disabled',
    );
  return mode;
}
export function assertSessionMode() {
  deploymentMode(process.env);
  if (submissionMode !== (process.env.TARGET_CUSTOMER_SUBMISSIONS === 'local'))
    throw new Error('Submission configuration changed');
  if (mutationMode !== (process.env.TARGET_CUSTOMER_MUTATIONS === 'local'))
    throw new Error('Mutation configuration changed');
  if (customerMode !== (process.env.TARGET_CUSTOMER_MODE === 'read-only'))
    throw new Error('Customer workspace mode changed during startup');
  const mode = process.env.TARGET_SESSION_MODE;
  const enrollment = process.env.TARGET_ONBOARDING_MODE ?? 'disabled';
  if (
    !['disabled', 'local'].includes(enrollment) ||
    enrollmentMode !== (enrollment === 'local') ||
    (enrollmentMode &&
      (!sessionMode ||
        process.env.WHATSAPP_ENABLED !== 'false' ||
        !/^[a-f0-9]{64}$/.test(process.env.LOCAL_OTP_SECRET ?? '') ||
        process.env.LOCAL_OTP_SECRET === process.env.SESSION_BFF_KEY ||
        process.env.LOCAL_OTP_SECRET === process.env.SESSION_CLIENT_SECRET))
  )
    throw new Error('Onboarding requires isolated local delivery');
  if (
    (mode !== undefined && mode !== 'disabled' && mode !== 'isolated') ||
    sessionMode !== (mode === 'isolated') ||
    (!sessionMode &&
      (process.env.SESSION_BFF_KEY || process.env.SESSION_CLIENT_SECRET))
  ) {
    throw new Error('Set a consistent TARGET_SESSION_MODE before Nest starts');
  }
}
export const SESSION_CONFIG = Symbol('SessionConfig');
export const minute = 60000;
export const secret = () => randomBytes(32).toString('base64url');
export const digest = (value: string) =>
  createHash('sha256').update(value).digest('hex');
export const callback = 'https://target-firm-staging.rwaq.app/session/callback';

export function sessionConfig() {
  const tenant = auth0Config();
  const clientId = process.env.SESSION_CLIENT_ID;
  const clientSecret = process.env.SESSION_CLIENT_SECRET;
  const bffKey = process.env.SESSION_BFF_KEY;
  const mutationKey = process.env.LOCAL_MUTATION_KEY;
  if (
    mutationMode
      ? !mutationKey ||
        !/^[0-9a-f]{64}$/.test(mutationKey) ||
        [bffKey, clientSecret, process.env.LOCAL_OTP_SECRET].includes(
          mutationKey,
        )
      : !!mutationKey
  )
    throw new Error(
      'Separate local mutation key required only for isolated writes',
    );
  if (
    !sessionMode ||
    process.env.SCHEDULED_JOBS_ENABLED !== 'false' ||
    process.env.AUTH0_CLIENT_SECRET ||
    process.env.AUTH0_MANAGEMENT_AUDIENCE ||
    tenant.services.length !== 0 ||
    tenant.domain !== 'https://target-firm-staging.eu.auth0.com' ||
    tenant.audience !== 'urn:target-firm:api' ||
    !clientId ||
    [
      'wnhANeyKCqSEBZQKOtcBmW7wP8v24SOk',
      'Z2eMkRcVxVeIfajZJnukNM6f4igwicB2',
      process.env.AUTH0_STAGING_CLIENT_ID,
    ].includes(clientId) ||
    !/^[A-Za-z0-9_-]{32}$/.test(clientId) ||
    tenant.humans.length !== 1 ||
    tenant.humans[0] !== clientId ||
    !clientSecret ||
    clientSecret.length < 32 ||
    !bffKey ||
    !/^[A-Za-z0-9_-]{43,128}$/.test(bffKey) ||
    bffKey === clientSecret ||
    process.env.AUTH0_ROLE_WRITES_ENABLED === 'true'
  )
    throw new Error('Isolated session settings required');
  return {
    tenant,
    clientId,
    clientSecret,
    bffKey,
    ...(mutationMode ? { mutationKey } : {}),
  };
}
export type SessionConfig = ReturnType<typeof sessionConfig>;
export function requireBff(key: unknown, expected: string) {
  if (
    typeof key !== 'string' ||
    !timingSafeEqual(Buffer.from(digest(key)), Buffer.from(digest(expected)))
  )
    throw new UnauthorizedException();
}
export function limits(roles: readonly string[]) {
  const staff = roles.some(
    (r) => !['user', 'client', 'subscriber'].includes(r),
  );
  return {
    staff,
    idle: (staff ? 15 : 30) * minute,
    absolute: (staff ? 8 : 12) * 60 * minute,
    devices: staff ? 3 : 5,
  };
}
