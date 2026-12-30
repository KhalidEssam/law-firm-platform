import { FeaturePolicy } from '../../features/feature.module';
import {
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
  UnauthorizedException,
} from '@nestjs/common';
import type { ApplicationSession, Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { PrismaIdentityResolver } from '../../infrastructure/persistence/auth/prisma-identity-resolver';
import { ResolveAuthenticatedUserUseCase } from '../../core/application/auth/use-cases/resolve-authenticated-user.use-case';
import type { VerifiedIdentity } from '../types/authenticated-user.types';
import { CustomerOnboarding } from '../onboarding/customer-onboarding';
import { SessionOidc, type LoginReturn } from './session-oidc';
import {
  SESSION_CONFIG,
  type SessionConfig,
  minute,
  digest,
  secret,
  limits,
  requireBff,
} from './session.config';

type Tx = Prisma.TransactionClient;
const credential = () => 'tf1_' + secret();
const live = (now: Date) => ({
  revokedAt: null,
  idleExpiresAt: { gt: now },
  absoluteExpiresAt: { gt: now },
});

async function lock(tx: Tx, userId: string, identityId: string) {
  // Same lock order as identity changes. Re-read credentials after the wait.
  await tx.$queryRaw`SELECT session_guard.lock_owner(${userId}, ${identityId})`;
  const link = await tx.userIdentity.findFirst({
    where: { id: identityId, userId },
    select: {
      issuer: true,
      providerUserId: true,
      deletedAt: true,
      linkedAt: true,
    },
  });
  if (!link || link.deletedAt) throw new UnauthorizedException();
  const account = await tx.sessionEpoch.findUnique({
    where: { key: 'account:' + userId },
  });
  const identity = await tx.sessionEpoch.findUnique({
    where: { key: 'identity:' + identityId },
  });
  return {
    link,
    securityVersion: account?.version ?? 0,
    identityVersion: identity?.version ?? 0,
    boundary: Math.max(
      account?.changedAt.getTime() ?? 0,
      identity?.changedAt.getTime() ?? 0,
      link.linkedAt?.getTime() ?? 0,
    ),
  };
}
async function resolve(tx: Tx, identity: VerifiedIdentity, userId: string) {
  const resolver = new ResolveAuthenticatedUserUseCase(
    new PrismaIdentityResolver(tx),
  );
  const actor = await resolver.execute(identity);
  if (actor.status !== 'active' || actor.userId !== userId)
    throw new ForbiddenException();
  return actor;
}
async function end(
  tx: Tx,
  where: Prisma.ApplicationSessionWhereInput,
  reason: string,
) {
  const rows = await tx.applicationSession.updateManyAndReturn({
    where: { ...where, revokedAt: null },
    data: { revokedAt: new Date(), revocationReason: reason },
    select: { id: true },
  });
  if (rows.length)
    await tx.sessionEvent.createMany({
      data: rows.map((row) => ({ sessionId: row.id, kind: reason })),
    });
  return rows.length;
}

@Injectable()
export class ApplicationSessions {
  constructor(
    private readonly db: PrismaService,
    private readonly oidc: SessionOidc,
    @Inject(SESSION_CONFIG) private readonly config: SessionConfig,
    private readonly features: FeaturePolicy,
    @Optional() private readonly onboarding?: CustomerOnboarding,
  ) {}
  checkCaller(key: unknown) {
    requireBff(key, this.config.bffKey);
  }
  async sharedLimit(operation: string, client: unknown) {
    if (this.onboarding) await this.onboarding.sharedLimit(operation, client);
  }
  private requireLogin(enroll: boolean) {
    const policy = this.features.accounts;
    if (policy && !(enroll ? policy.registration : policy.login))
      throw new ForbiddenException();
  }
  async begin(enroll = false) {
    this.requireLogin(enroll);
    if (enroll && !this.onboarding) throw new ForbiddenException();
    const state = secret(),
      browser = secret();
    const location = await this.oidc.authorize(state, browser, enroll);
    await this.db.loginTransaction.deleteMany({
      where: { expiresAt: { lte: new Date() } },
    });
    await this.db.loginTransaction.create({
      data: {
        stateHash: digest(state),
        browserHash: digest(enroll ? 'enroll:' + browser : browser),
        issuer: this.config.tenant.issuer,
        clientId: this.config.clientId,
        expiresAt: new Date(Date.now() + 5 * minute),
      },
    });
    return { location, browser };
  }
  async complete(input: LoginReturn) {
    const { clientId, tenant } = this.config;
    const [attempt] = await this.db.loginTransaction.updateManyAndReturn({
      where: {
        stateHash: digest(input.state),
        browserHash: {
          in: [digest(input.browser), digest('enroll:' + input.browser)],
        },
        issuer: tenant.issuer,
        clientId,
        consumedAt: null,
        expiresAt: { gt: new Date() },
      },
      data: { consumedAt: new Date() },
    });
    if (!attempt) throw new UnauthorizedException();
    const enroll = attempt.browserHash === digest('enroll:' + input.browser);
    this.requireLogin(enroll);
    const { identity, mfaAt, expiresAt } = await this.oidc.exchange(
      input,
      attempt.createdAt,
      enroll,
    );
    const { issuer, sub, loginAt } = identity;
    if (enroll) {
      if (!this.onboarding || !loginAt || attempt.expiresAt <= new Date())
        throw new UnauthorizedException();
      return this.onboarding.open(
        identity,
        clientId,
        input.browser,
        expiresAt,
        mfaAt,
        attempt.createdAt,
      );
    }
    return this.db.$transaction(async (tx) => {
      const record = await tx.userIdentity.findUnique({
        where: { issuer_providerUserId: { issuer, providerUserId: sub } },
        select: { id: true, userId: true },
      });
      if (!record || !loginAt) throw new ForbiddenException();
      const { id: identityId, userId } = record;
      const { link, securityVersion, identityVersion, boundary } = await lock(
        tx,
        userId,
        identityId,
      );
      const now = new Date();
      if (
        attempt.expiresAt <= now ||
        expiresAt <= now ||
        attempt.createdAt.getTime() <= boundary ||
        loginAt * 1000 <= boundary ||
        link.issuer !== issuer ||
        link.providerUserId !== sub
      )
        throw new UnauthorizedException();
      const actor = await resolve(tx, identity, userId);
      const policy = limits(actor.roles);
      if (
        (policy.staff || link.linkedAt || !sub.startsWith('auth0|')) &&
        !mfaAt
      )
        throw new ForbiddenException('Fresh MFA required');
      const absoluteExpiresAt = new Date(
        Math.min(expiresAt.getTime(), now.getTime() + policy.absolute),
      );
      const current = await tx.applicationSession.findMany({
        where: { userId, ...live(now) },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        select: { id: true },
      });
      const overflow = current.slice(policy.devices - 1);
      if (overflow.length)
        await end(
          tx,
          { id: { in: overflow.map((s) => s.id) } },
          'device_limit',
        );
      const token = credential();
      await tx.applicationSession.create({
        data: {
          identityId,
          userId,
          issuer,
          subject: sub,
          clientId,
          identityVersion,
          securityVersion,
          roles: [...actor.roles],
          permissions: [...actor.permissions],
          authenticatedAt: new Date(loginAt * 1000),
          mfaAt,
          createdAt: now,
          lastActivityAt: now,
          absoluteExpiresAt,
          idleExpiresAt: new Date(
            Math.min(+absoluteExpiresAt, +now + policy.idle),
          ),
          credentials: { create: { digest: digest(token) } },
          events: { create: { kind: 'login' } },
        },
      });
      return { token, expiresAt: absoluteExpiresAt };
    });
  }

  // Replay must commit the family revocation before the guard returns 401.
  async authenticate(token: string, rotate = false) {
    if (!/^tf1_[A-Za-z0-9_-]{43}$/.test(token))
      throw new UnauthorizedException();
    const where = { digest: digest(token) };
    const pointer = await this.db.sessionCredential.findUnique({
      where,
      select: { session: { select: { userId: true, identityId: true } } },
    });
    if (!pointer) throw new UnauthorizedException();
    const { userId, identityId } = pointer.session;
    const result = await this.db.$transaction(async (tx) => {
      const epoch = await lock(tx, userId, identityId);
      const row = await tx.sessionCredential.findUnique({
        where,
        include: { session: true },
      });
      if (!row || row.session.revokedAt) return;
      const s = row.session;
      const now = new Date();
      const reject = async (reason: string) => {
        await end(tx, { id: s.id }, reason);
      };
      if (row.consumedAt) {
        await reject('reuse');
        return;
      }
      if (s.idleExpiresAt <= now || s.absoluteExpiresAt <= now) {
        await reject('expired');
        return;
      }
      if (
        s.securityVersion !== epoch.securityVersion ||
        s.identityVersion !== epoch.identityVersion ||
        s.issuer !== this.config.tenant.issuer ||
        s.clientId !== this.config.clientId ||
        epoch.link.providerUserId !== s.subject ||
        epoch.link.issuer !== s.issuer
      ) {
        await reject('invalidated');
        return;
      }
      const actor = await resolve(tx, principal(s), s.userId);
      const next = rotate ? credential() : undefined;
      if (next) {
        await tx.sessionCredential.update({ where, data: { consumedAt: now } });
        await tx.sessionCredential.create({
          data: { sessionId: s.id, digest: digest(next) },
        });
        await tx.sessionEvent.create({
          select: { id: true },
          data: { sessionId: s.id, kind: 'rotated' },
        });
      }
      const idleExpiresAt = new Date(
        Math.min(+s.absoluteExpiresAt, +now + limits(s.roles).idle),
      );
      await tx.applicationSession.update({
        where: { id: s.id },
        data: { lastActivityAt: now, idleExpiresAt },
      });
      return { actor, id: s.id, token: next, expiresAt: s.absoluteExpiresAt };
    });
    if (!result) throw new UnauthorizedException();
    return result;
  }
  async devices(userId: string, current: string) {
    const rows = await this.db.applicationSession.findMany({
      where: { userId, ...live(new Date()) },
      select: {
        id: true,
        createdAt: true,
        lastActivityAt: true,
        absoluteExpiresAt: true,
      },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((row) => ({ ...row, current: row.id === current }));
  }
  async logout(userId: string, current: string, target: string) {
    await this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT session_guard.lock_owner(${userId}, NULL)`;
      const s = await tx.applicationSession.findFirst({
        where: { id: current, userId, ...live(new Date()) },
      });
      if (!s) throw new UnauthorizedException();
      if (
        target !== current &&
        Date.now() - s.authenticatedAt.getTime() > 5 * minute
      )
        throw new ForbiddenException('Sign in again');
      if (target === 'all') {
        const key = 'account:' + userId,
          changedAt = new Date();
        await tx.sessionEpoch.upsert({
          where: { key },
          create: { key, version: 1, changedAt },
          update: { version: { increment: 1 }, changedAt },
        });
        await end(tx, { userId }, 'logout_all');
      } else if (
        !(await end(
          tx,
          { id: target, userId },
          target === current ? 'logout' : 'device_revoked',
        ))
      )
        throw new NotFoundException();
    });
  }
}

function principal(s: ApplicationSession): VerifiedIdentity {
  const created = Math.floor(s.createdAt.getTime() / 1000);
  return {
    kind: 'human',
    sub: s.subject,
    issuer: s.issuer,
    roles: s.roles,
    permissions: s.permissions,
    issuedAt: created,
    sessionStartedAt: created,
    loginAt: s.authenticatedAt.getTime() / 1000,
  };
}
