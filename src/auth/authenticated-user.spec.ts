import { LITIGATION_UNIT_OF_WORK } from '../core/domain/litigation-case/ports/litigation.uow';
import { LEGAL_OPINION_UNIT_OF_WORK } from '../core/domain/legal-opinion/port/legal-opinion.uow';
import { RequestMethod } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { IS_PUBLIC_KEY } from './decorators/public.decorator';
import { MembershipController } from '../interface/http/membership.controller';
import { MEMBERSHIP_UNIT_OF_WORK } from '../core/domain/membership/ports/membership.uow';
import { IdentityChallengeUseCase } from '../core/application/auth/use-cases/identity-challenge.use-case';
import {
  IDENTITY_RESOLVER,
  type IdentityResolver,
} from '../core/application/auth/ports/identity-resolver.port';
import { IdentityStore } from '../core/application/auth/ports/identity-store.port';
import { JwtStrategy } from './jwt.strategy';
import {
  IdentityChallengeStore,
  IdentityProofVerifier,
} from '../core/application/auth/ports/identity-challenge.port';
import { createHash, generateKeyPairSync } from 'node:crypto';
import type { Server } from 'node:http';
import {
  ForbiddenException,
  type INestApplication,
  ValidationPipe,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import * as jwks from 'jwks-rsa';
import request from 'supertest';
import { ROLE_PROVIDER } from './role.provider';
import { AppModule } from '../app.module';
import { PrismaService } from '../prisma/prisma.service';
import { SendMobileOtpUseCase } from '../core/application/use-cases/send-mobile-otp.use-case';
import { GetUserByIdUseCase } from '../core/application/use-cases/get-user-by-id.use-case';
import { SyncAuth0UserUseCase } from '../core/application/use-cases/sync-auth0-user.use-case';
import { AddPaymentMethodUseCase } from '../core/application/payment-method/use-cases/payment-method.use-cases';
import { UploadDocumentUseCase } from '../core/application/document/use-cases';
import {
  CreateConsultationRequestUseCase,
  ListConsultationRequestsUseCase,
} from '../core/application/consultation/use-cases/consultation.use-cases';
import { UpdateLitigationCaseUseCase } from '../core/application/litigation-case/use-cases/litigation-case.use-cases';
import type { IdentityRecord } from '../core/application/auth/ports/identity-resolver.port';

jest.mock('jwks-rsa', () => ({ passportJwtSecret: jest.fn() }));

const issuer = 'https://tenant.invalid/';
const sub = 'google-oauth2|external-123';
const userId = 'b3b4d5c1-6bde-409a-a458-ee7ab527892c';
const otherId = '6a1fbc99-2dc6-4388-98b9-10742aa0ee3d';
const roleClaim = 'https://exoln.com/roles';
const links = jest.fn<Promise<IdentityRecord[]>, [unknown]>();
const tiers = jest.fn().mockResolvedValue([]);
const lockMembership = jest
  .fn<Promise<null>, [string, string | null, boolean]>()
  .mockResolvedValue(null);
const transaction = jest.fn(
  (work: (tx: { lockMembership: typeof lockMembership }) => Promise<unknown>) =>
    work({ lockMembership }),
);
const membership = jest
  .fn<Promise<null>, [{ where: { userId: string } }]>()
  .mockResolvedValue(null);
const sendOtp = jest.fn().mockResolvedValue({ success: true });
const sync = jest.fn();
const assignRole = jest.fn().mockResolvedValue(undefined);
const profile = jest.fn();
const updateProfile = jest.fn();
const addMethod = jest.fn().mockResolvedValue({});
const upload = jest
  .fn()
  .mockResolvedValue({ success: true, document: { id: 'doc' } });
const list = jest.fn().mockResolvedValue({ data: [] });
const create = jest.fn().mockResolvedValue({});
const updateCase = jest.fn().mockResolvedValue({});
const otherOwner = { getValue: () => otherId };

function link(
  profileStatus: IdentityRecord['user']['profileStatus'] = 'active',
): IdentityRecord {
  return {
    issuer,
    deletedAt: null,
    linkedAt: null,
    reviewState: 'current',
    restoredAt: null,
    user: { id: userId, profileStatus, deletedAt: null },
  };
}

describe('AUTH-01 authenticated requests', () => {
  let app: INestApplication<Server>;
  const { publicKey, privateKey } = generateKeyPairSync('rsa', {
    modulusLength: 2048,
  });
  const jwt = new JwtService({
    privateKey,
    signOptions: { algorithm: 'RS256' },
  });
  const env = { ...process.env };

  function token(overrides: Record<string, unknown> = {}) {
    return (
      'Bearer ' +
      jwt.sign({
        iss: issuer,
        aud: 'test-api',
        azp: 'web',
        scope: Array.isArray(overrides.permissions)
          ? ['openid', ...overrides.permissions.map(String)].join(' ')
          : 'openid',
        sub,
        [roleClaim]: ['user'],
        exp: Math.floor(Date.now() / 1000) + 120,
        ...overrides,
      })
    );
  }

  beforeAll(async () => {
    process.env.AUTH0_DOMAIN = issuer;
    process.env.AUTH0_AUDIENCE = 'test-api';
    process.env.AUTH0_ALLOWED_CLIENT_IDS = 'web,public-spa';
    process.env.AUTH0_SERVICE_CLIENT_IDS = 'worker';
    process.env.AUTH0_MANAGEMENT_AUDIENCE = '';
    process.env.AUTH0_ROLE_WRITES_ENABLED = 'false';
    process.env.LOG_LEVEL = 'silent';
    jest
      .mocked(jwks.passportJwtSecret)
      .mockReturnValue((_req, _token, done) =>
        done(null, publicKey.export({ type: 'spki', format: 'pem' })),
      );

    // Real global guards, strategy, identity adapter and controllers. No external I/O.
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PrismaService)
      .useValue({
        userIdentity: { findMany: links },
        userRole: {
          findMany: () =>
            Promise.resolve(
              Object.entries({
                user: [],
                subscriber: [
                  'read:payment-methods',
                  'write:payment-methods',
                  'consultation:read',
                  'consultation:create',
                  'case:read',
                  'case:update',
                ],
                client: ['opinion:read'],
                provider: ['consultation:read'],
                admin: ['read:payment-methods'],
                platform: ['read:memberships', 'create:service-usage'],
                system_admin: [
                  'roles:assign',
                  'create:service-usage',
                  'update:users',
                  'read:users',
                  'delete:users',
                  'create:tier-services',
                  'read:memberships',
                  'complete:membership-payments',
                ],
              }).map(([name, names]) => ({
                role: {
                  name,
                  permissions: names.map((permission) => ({
                    permission: { name: permission },
                  })),
                },
              })),
            ),
        },
        membership: { findFirst: membership },
        membershipTier: { findMany: tiers },
      })
      .overrideProvider(MEMBERSHIP_UNIT_OF_WORK)
      .useValue({ transaction })
      .overrideProvider('IWhatsAppService')
      .useValue({})
      .overrideProvider(ROLE_PROVIDER)
      .useValue({ assignRole })
      .overrideProvider(SendMobileOtpUseCase)
      .useValue({ execute: sendOtp })
      .overrideProvider('IPaymentMethodRepository')
      .useValue({
        findById: () =>
          Promise.resolve({
            userId: otherOwner,
            toJSON: () => ({ id: otherId }),
          }),
      })
      .overrideProvider(SyncAuth0UserUseCase)
      .useValue({ execute: sync })
      .overrideProvider(GetUserByIdUseCase)
      .useValue({ execute: profile })
      .overrideProvider('IUserRepository')
      .useValue({ updateProfile })
      .overrideProvider(AddPaymentMethodUseCase)
      .useValue({ execute: addMethod })
      .overrideProvider(UploadDocumentUseCase)
      .useValue({ execute: upload })
      .overrideProvider(CreateConsultationRequestUseCase)
      .useValue({ execute: create })
      .overrideProvider(ListConsultationRequestsUseCase)
      .useValue({ execute: list })
      .overrideProvider(UpdateLitigationCaseUseCase)
      .useValue({ execute: updateCase })
      .overrideProvider(LITIGATION_UNIT_OF_WORK)
      .useValue({ transaction: (work) => work({ find: async () => null }) })
      .overrideProvider(LEGAL_OPINION_UNIT_OF_WORK)
      .useValue({ transaction: (work) => work({ find: async () => null }) })
      .compile();
    app = module.createNestApplication({ logger: false });
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
        transformOptions: { enableImplicitConversion: true },
      }),
    );
    await app.init();
  }, 30000);

  afterAll(async () => {
    await app?.close();
    process.env = env;
  });

  beforeEach(() => {
    jest.clearAllMocks();
    links.mockResolvedValue([link()]);
    const user = {
      id: userId,
      email: { getValue: () => 'client@example.org' },
      username: { getValue: () => 'client' },
      isActive: () => true,
      isPending: () => false,
      isDeleted: () => false,
    };
    profile.mockResolvedValue(user);
    updateProfile.mockResolvedValue(user);
    sync.mockResolvedValue(user);
  });

  const http = () => request(app.getHttpServer());

  it('strips internal machine grants and unknown values from development human claims after signature validation', async () => {
    links.mockResolvedValue([]);
    const actual = await app.get(JwtStrategy).validate({
      iss: issuer,
      aud: 'test-api',
      azp: 'web',
      iat: Math.floor(Date.now() / 1000),
      exp: Math.floor(Date.now() / 1000) + 60,
      scope: 'read:users notification:dispatch',
      sub,
      'https://exoln.com/roles': ['user', 'system', 'unrecognized', 'user'],
      permissions: ['read:users', 'notification:dispatch', 'unknown'],
    });
    expect(actual.roles).toEqual(['user']);
    expect(actual.permissions).toEqual(['read:users']);
  });

  it('rejects a revoked target on the direct Auth0 role assignment route', async () => {
    links
      .mockResolvedValueOnce([link()])
      .mockResolvedValueOnce([{ ...link(), deletedAt: new Date() }]);
    await http()
      .post('/roles/assign')
      .set(
        'Authorization',
        token({ [roleClaim]: ['system admin'], permissions: ['roles:assign'] }),
      )
      .send({ userId: 'auth0|removed', role: 'role-id' })
      .expect(404);
    expect(links).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: { issuer, providerUserId: 'auth0|removed' },
      }),
    );
    expect(assignRole).not.toHaveBeenCalled();
  });

  it('forbids self assignment through a linked subject', async () => {
    await http()
      .post('/roles/assign')
      .set(
        'Authorization',
        token({ [roleClaim]: ['system admin'], permissions: ['roles:assign'] }),
      )
      .send({ userId: 'auth0|linked', role: 'admin' })
      .expect(403);
    expect(assignRole).not.toHaveBeenCalled();
  });

  it('binds the browser callback to a secure cookie and keeps confirmation separate', async () => {
    const store = app.get(IdentityStore);
    const verifier = app.get(IdentityProofVerifier);
    const challenges = app.get(IdentityChallengeStore);
    const now = new Date();
    const owner = {
      id: 'owner',
      provider: 'google_oauth2' as const,
      providerUserId: sub,
      isPrimary: true,
      displayName: null,
      email: null,
      createdAt: now,
      lastLoginAt: null,
      linkedAt: null,
    };
    const issued = {
      id: 'authorization-id',
      operation: 'unlink' as const,
      targetIdentityId: 'owner',
      proofIdentityId: 'second',
      status: 'pending' as const,
      expiresAt: now,
    };
    const listActive = jest.spyOn(store, 'listActive').mockResolvedValue([
      owner,
      {
        ...owner,
        id: 'second',
        provider: 'apple',
        providerUserId: 'apple|2',
        isPrimary: false,
      },
    ]);
    const authorize = jest.spyOn(verifier, 'authorize').mockResolvedValue({
      connection: 'apple',
      authorizationUrl: 'https://tenant.invalid/authorize',
    });
    const begin = jest.spyOn(challenges, 'begin').mockResolvedValue(issued);
    const claim = jest.spyOn(challenges, 'claim').mockResolvedValue({
      id: issued.id,
      issuer,
      proofSubject: 'apple|2',
      connection: 'apple',
      createdAt: now,
    });
    const verify = jest.spyOn(verifier, 'verify').mockResolvedValue(now);
    const finish = jest
      .spyOn(challenges, 'finish')
      .mockResolvedValue(undefined);
    const change = jest
      .spyOn(store, 'changeActive')
      .mockResolvedValue(undefined);
    try {
      const auth = token();
      const result = await http()
        .post('/users/me/identities/owner/unlink-challenge')
        .set('Authorization', auth)
        .send({ proofIdentityId: 'second' })
        .expect('Cache-Control', 'no-store')
        .expect(201);
      expect(listActive).toHaveBeenCalledWith(userId);
      const sent = begin.mock.calls[0][0];
      const [, provider, actualState, secret] = authorize.mock.calls[0];
      expect(provider).toBe('apple');
      const cookie = String(result.headers['set-cookie'][0]);
      expect(cookie).toContain('__Host-identity-verification=' + secret);
      for (const option of ['HttpOnly', 'Secure', 'SameSite=Lax', 'Path=/'])
        expect(cookie).toContain(option);
      expect(result.text).not.toContain(secret);
      expect(sent.sessionHash).toBe(
        createHash('sha256').update(auth.slice(7)).digest('hex'),
      );
      expect(sent.initiatingSubject).toBe(sub);
      expect(actualState).toHaveLength(43);
      await http()
        .get('/auth/identity/callback')
        .query({ code: 'fixture', state: actualState })
        .set('Cookie', cookie.split(';')[0])
        .expect('Referrer-Policy', 'no-referrer')
        .expect('Cache-Control', 'no-store')
        .expect(200);
      expect(claim).toHaveBeenCalledWith(sent.stateHash, sent.browserHash);
      expect(verify).toHaveBeenCalledWith(
        expect.anything(),
        'fixture',
        actualState,
        secret,
      );
      expect(finish).toHaveBeenCalledWith(issued.id, now);
      expect(change).not.toHaveBeenCalled();
      await http()
        .delete('/users/me/identities/owner')
        .set('Authorization', auth)
        .set('X-Identity-Challenge', issued.id)
        .expect(200);
      expect(change.mock.calls[0][0]).toEqual({
        userId,
        issuer,
        initiatingSubject: sub,
        sessionHash: sent.sessionHash,
        challengeId: issued.id,
        operation: 'unlink',
        targetIdentityId: 'owner',
      });
    } finally {
      jest.restoreAllMocks();
    }
  });

  it('requires explicit confirmation and rejects caller-selected account fields', async () => {
    const auth = token();
    const path = '/users/me/identities/link';
    const confirm = '/users/me/identity-challenges/request/confirm';
    await http().post(path).send({ provider: 'apple' }).expect(401);
    await http()
      .post(path)
      .set('Authorization', auth)
      .send({ provider: 'arbitrary' })
      .expect(400);
    await http()
      .post(path)
      .set('Authorization', auth)
      .send({ provider: 'apple', userId: otherId, sub: 'apple|claim' })
      .expect(400);
    await http().post(confirm).set('Authorization', auth).send({}).expect(400);
    await http()
      .post(confirm)
      .set('Authorization', auth)
      .send({ intent: 'link', roles: ['admin'] })
      .expect(400);
    links.mockResolvedValue([link('pending')]);
    await http()
      .post(path)
      .set('Authorization', auth)
      .send({ provider: 'apple' })
      .expect(403);
  });

  it('routes both link challenges and confirmation through the original authenticated account', async () => {
    const service = app.get(IdentityChallengeUseCase);
    const response = {
      id: 'request',
      targetIdentityId: null,
      proofIdentityId: 'login',
      operation: 'link' as const,
      requestedProvider: 'apple' as const,
      status: 'pending' as const,
      expiresAt: new Date(),
      authorizationUrl: 'https://tenant.invalid/authorize',
    };
    const first = jest
      .spyOn(service, 'begin')
      .mockResolvedValue({ browserSecret: 'first', response });
    const second = jest
      .spyOn(service, 'startCandidate')
      .mockResolvedValue({ browserSecret: 'second', response });
    const finish = jest.spyOn(service, 'confirmLink').mockResolvedValue({
      id: 'secondary',
      provider: 'apple',
      isPrimary: false,
    });
    try {
      const auth = token();
      const path = '/users/me/identity-challenges/request';
      await http()
        .post('/users/me/identities/link')
        .set('Authorization', auth)
        .send({ provider: 'apple' })
        .expect('Set-Cookie', /verification=first/)
        .expect(201);
      const session = first.mock.calls[0][0];
      expect(session.userId).toBe(userId);
      expect(first).toHaveBeenCalledWith(session, null, {
        operation: 'link',
        provider: 'apple',
      });
      await http()
        .post(path + '/verify-provider')
        .set('Authorization', auth)
        .expect('Set-Cookie', /verification=second/)
        .expect(201);
      expect(second).toHaveBeenCalledWith(session, 'request');
      expect(finish).not.toHaveBeenCalled();
      await http()
        .post(path + '/confirm')
        .set('Authorization', auth)
        .send({ intent: 'link' })
        .expect(201);
      expect(finish).toHaveBeenCalledWith(session, 'request');
    } finally {
      jest.restoreAllMocks();
    }
  });

  it('applies the local permission ceiling before evaluating the guards on an explicit login', async () => {
    const adapter = app.get<IdentityResolver>(IDENTITY_RESOLVER);
    const grants = jest
      .spyOn(adapter, 'activeGrants')
      .mockResolvedValue([{ name: 'user', permissions: [] }]);
    links.mockResolvedValue([
      { ...link(), linkedAt: new Date(Date.now() - 60000) },
    ]);
    const claims = {
      [roleClaim]: ['user', 'system admin'],
      permissions: ['roles:assign'],
    };
    try {
      await http()
        .get('/users/me')
        .set('Authorization', token(claims))
        .expect(403);
      const auth = token({
        ...claims,
        'https://exoln.com/login_at': Math.floor(Date.now() / 1000),
      });
      await http().get('/users/me').set('Authorization', auth).expect(200);
      await http()
        .post('/roles/assign')
        .set('Authorization', auth)
        .send({ userId: 'apple|2', role: 'role' })
        .expect(403);
      expect(grants).toHaveBeenCalledWith(userId);
      expect(assignRole).not.toHaveBeenCalled();
    } finally {
      jest.restoreAllMocks();
    }
  });

  it('denies both identity mutations with only a valid bearer token', async () => {
    const auth = token();
    await http()
      .delete('/users/me/identities/identity')
      .set('Authorization', auth)
      .expect(403);
    await http()
      .patch('/users/me/identities/identity/set-primary')
      .set('Authorization', auth)
      .expect(403);
  });

  it('requires a linked session for challenges, valid input for unlink and a browser secret for callbacks', async () => {
    await http()
      .post('/users/me/identities/identity/primary-challenge')
      .expect(401);
    await http().get('/users/me/identity-challenges/any').expect(401);
    await http().delete('/users/me/identity-challenges/any').expect(401);
    await http()
      .post('/users/me/identities/identity/unlink-challenge')
      .set('Authorization', token())
      .send({ userId: otherId })
      .expect(400);
    await http()
      .get('/auth/identity/callback')
      .query({ state: 'x'.repeat(43), code: 'ignored' })
      .expect(403);
    links.mockResolvedValue([link('pending')]);
    await http()
      .post('/users/me/identities/identity/primary-challenge')
      .set('Authorization', token())
      .expect(403);
  });

  it('retires POST /users even for previously valid registration requests', async () => {
    for (const extra of [
      {},
      { password: 'fixture-only' },
      { auth0Id: 'auth0|reserved' },
    ]) {
      await http()
        .post('/users')
        .send({ username: 'newuser', email: 'new@example.org', ...extra })
        .expect(404);
    }
    expect(sync).not.toHaveBeenCalled();
    expect(updateProfile).not.toHaveBeenCalled();
  });

  it('rejects historical and held subjects during sign-in and role assignment', async () => {
    for (const reviewState of ['historical', 'held'] as const) {
      const untrusted = { ...link(), reviewState };
      links.mockResolvedValue([untrusted]);
      await http()
        .get('/users/me')
        .set('Authorization', token({ email: 'client@example.org' }))
        .expect(403);
      links.mockResolvedValueOnce([link()]).mockResolvedValueOnce([untrusted]);
      await http()
        .post('/roles/assign')
        .set(
          'Authorization',
          token({
            [roleClaim]: ['system admin'],
            permissions: ['roles:assign'],
          }),
        )
        .send({ userId: 'apple|reserved', role: 'role-id' })
        .expect(404);
    }
    expect(assignRole).not.toHaveBeenCalled();
    expect(sync).not.toHaveBeenCalled();
  });

  it('keeps public routes public and protects first login', async () => {
    await http().get('/health/live').expect(200);
    await http().get('/users/me').expect(401);
    expect(links).not.toHaveBeenCalled();
  });

  it.each([
    { exp: 1 },
    { exp: Math.floor(Date.now() / 1000) + 90000 },
    { iat: Math.floor(Date.now() / 1000) + 60 },
    { nbf: Math.floor(Date.now() / 1000) + 60 },
    { azp: 'management' },
    { azp: 'worker' },
    { azp: undefined },
    { aud: ['test-api', issuer + 'api/v2/'] },
    { aud: 'web' },
    { sub: 'unknown|123' },
    { sub: 'worker@clients' },
    { gty: 'client-credentials' },
    { scope: undefined },
    { scope: ['read:users'] },
    { scope: 'openid  read:users' },
    { sub: '' },
    { iss: 'https://other.invalid/' },
    { aud: 'other' },
    { [roleClaim]: 'user' },
    { permissions: [false] },
  ])('rejects invalid claims before database lookup %j', async (claims) => {
    await http()
      .get('/memberships/me')
      .set('Authorization', token(claims))
      .expect(401);
    expect(links).not.toHaveBeenCalled();
  });

  it('accepts an API plus userinfo audience and denies RBAC grants outside delegated scope', async () => {
    const auth = token({
      aud: ['test-api', issuer + 'userinfo'],
      scope: 'openid',
      permissions: ['read:users'],
      [roleClaim]: ['user', 'system_admin'],
    });
    await http().get('/users/me').set('Authorization', auth).expect(200);
    await http().get('/users').set('Authorization', auth).expect(403);
  });
  it.each(['iat', 'exp'])('requires signed %s before lookup', async (field) => {
    const bearer = jwt.sign(
      {
        iss: issuer,
        aud: 'test-api',
        sub,
        azp: 'web',
        scope: 'openid',
        ...(field === 'iat'
          ? { exp: Math.floor(Date.now() / 1000) + 120 }
          : {}),
      },
      { noTimestamp: field === 'iat' },
    );
    await http()
      .get('/users/me')
      .set('Authorization', 'Bearer ' + bearer)
      .expect(401);
    expect(links).not.toHaveBeenCalled();
  });
  it('checks primary identity grants on role-only routes once per request', async () => {
    const spy = jest
      .spyOn(app.get<IdentityResolver>(IDENTITY_RESOLVER), 'activeGrants')
      .mockResolvedValueOnce([]);
    try {
      await http()
        .get('/users/me/identities')
        .set('Authorization', token())
        .expect(403);
      expect(spy).toHaveBeenCalledTimes(1);
    } finally {
      spy.mockRestore();
    }
  });
  it('resolves two linked subjects to the same local membership with one lookup per request', async () => {
    for (const subject of [sub, 'apple|another']) {
      await http()
        .get('/memberships/me')
        .set('Authorization', token({ sub: subject, userId: otherId }))
        .expect(200);
      expect(links).toHaveBeenLastCalledWith(
        expect.objectContaining({
          where: { issuer: { in: [issuer, ''] }, providerUserId: subject },
        }),
      );
      expect(membership.mock.calls.at(-1)?.[0].where.userId).toBe(userId);
    }
    expect(links).toHaveBeenCalledTimes(2);
    expect(sync).not.toHaveBeenCalled();
  });

  it.each(['suspended', 'deactivated'] as const)(
    'denies a %s account even after an active request',
    async (status) => {
      const auth = token();
      await http()
        .get('/memberships/me')
        .set('Authorization', auth)
        .expect(200);
      links.mockResolvedValue([link(status)]);
      await http()
        .get('/memberships/me')
        .set('Authorization', auth)
        .expect(403);
      await http().get('/users/me').set('Authorization', auth).expect(403);
      expect(membership).toHaveBeenCalledTimes(1);
      expect(sync).not.toHaveBeenCalled();
    },
  );

  it('denies revoked, deleted and ambiguous identities even on first login', async () => {
    for (const records of [
      [{ ...link(), deletedAt: new Date() }],
      [{ ...link(), user: { ...link().user, deletedAt: new Date() } }],
      [link(), link()],
    ]) {
      links.mockResolvedValue(records);
      await http()
        .get('/users/me')
        .set('Authorization', token({ email: 'client@example.org' }))
        .expect(403);
      await http()
        .get('/memberships/me')
        .set('Authorization', token())
        .expect(403);
    }
    expect(sync).not.toHaveBeenCalled();
    expect(membership).not.toHaveBeenCalled();
  });

  it.each([true, false])(
    'passes paired email verification (%s) to isolated onboarding',
    async (verified) => {
      links.mockResolvedValue([]);
      const email = 'client@example.org';
      await http()
        .get('/users/me')
        .set(
          'Authorization',
          token({
            email,
            'https://exoln.com/email': email,
            'https://exoln.com/email_verified': verified,
          }),
        )
        .expect(verified ? 200 : 403);
      if (!verified) {
        expect(sync).not.toHaveBeenCalled();
        return;
      }
      expect(sync).toHaveBeenCalledWith(
        expect.objectContaining({
          email,
          emailVerified: verified,
          auth0Id: sub,
        }),
      );
    },
  );
  it('reads a namespaced address without assuming verification', async () => {
    links.mockResolvedValue([]);
    await http()
      .get('/users/me')
      .set(
        'Authorization',
        token({ 'https://exoln.com/email': 'client@example.org' }),
      )
      .expect(403);
    expect(sync).not.toHaveBeenCalled();
  });
  it.each([
    { 'https://exoln.com/email': 'other@example.org' },
    { 'https://exoln.com/email': ['client@example.org'] },
    { 'https://exoln.com/email_verified': true },
    {
      'https://exoln.com/email': 'client@example.org',
      'https://exoln.com/email_verified': 'true',
    },
    {
      'https://exoln.com/email': 'client@example.org',
      'https://exoln.com/email_verified': true,
      email_verified: false,
    },
    { 'https://exoln.com/login_at': 1.1 },
    { 'https://exoln.com/session_started_at': -1 },
    { 'https://exoln.com/login_at': Math.floor(Date.now() / 1000) + 3600 },
    { [roleClaim]: ['user', false] },
    { permissions: [{}] },
  ])(
    'rejects invalid or conflicting claims before identity resolution %#',
    async (invalid) => {
      await http()
        .get('/users/me')
        .set(
          'Authorization',
          token({ email: 'client@example.org', ...invalid }),
        )
        .expect(401);
      expect(links).not.toHaveBeenCalled();
      expect(sync).not.toHaveBeenCalled();
    },
  );
  it('limits first login to the explicitly marked profile endpoint', async () => {
    links.mockResolvedValue([]);
    const auth = token({
      'https://exoln.com/email': 'client@example.org',
      'https://exoln.com/email_verified': true,
    });
    await http().get('/memberships/me').set('Authorization', auth).expect(403);
    await http()
      .patch('/users/me')
      .set('Authorization', auth)
      .send({})
      .expect(403);
    await http().get('/users/me').set('Authorization', token()).expect(403);
    await http().get('/users/me').set('Authorization', auth).expect(200);
    expect(sync).toHaveBeenCalledTimes(1);
    expect(sync).toHaveBeenCalledWith(
      expect.objectContaining({ auth0Id: sub }),
    );
    expect(updateProfile).not.toHaveBeenCalled();
  });

  it('does not run first-login sync when identity lookup fails', async () => {
    links.mockRejectedValueOnce(new Error('Identity lookup unavailable'));
    await http()
      .get('/users/me')
      .set('Authorization', token({ email: 'client@example.org' }))
      .expect(500);
    expect(sync).not.toHaveBeenCalled();
    expect(profile).not.toHaveBeenCalled();
  });

  it('withholds a disabled profile returned by first-login sync', async () => {
    links.mockResolvedValue([]);
    sync.mockResolvedValueOnce({
      isDeleted: () => false,
      isActive: () => false,
      isPending: () => false,
    });
    await http()
      .get('/users/me')
      .set(
        'Authorization',
        token({
          'https://exoln.com/email': 'client@example.org',
          'https://exoln.com/email_verified': true,
        }),
      )
      .expect(403);
    expect(sync).toHaveBeenCalledTimes(1);
  });

  it('permits pending profile completion without running account sync', async () => {
    links.mockResolvedValue([link('pending')]);
    await http().get('/users/me').set('Authorization', token()).expect(200);
    await http()
      .patch('/users/me')
      .set('Authorization', token())
      .send({ fullName: 'Sample' })
      .expect(200);
    expect(profile).toHaveBeenCalledWith(userId);
    expect(updateProfile).toHaveBeenCalledWith(userId, { fullName: 'Sample' });
    await http()
      .get('/memberships/me')
      .set('Authorization', token())
      .expect(403);
    await http()
      .get('/users/me/identities')
      .set('Authorization', token())
      .expect(403);
    expect(sync).not.toHaveBeenCalled();
  });

  it('allows a pending user to request an OTP only for their local account', async () => {
    links.mockResolvedValue([link('pending')]);
    const phoneNumber = '+15550101234';
    await http()
      .post('/users/me/send-mobile-otp')
      .set('Authorization', token())
      .send({ phoneNumber })
      .expect(200);
    expect(sendOtp).toHaveBeenCalledWith({ userId, phoneNumber });
    expect(sync).not.toHaveBeenCalled();
  });

  it('uses every role when evaluating an existing administrative read policy', async () => {
    const permissions = ['read:payment-methods'];
    const path = '/payment-methods/' + otherId;
    await http()
      .get(path)
      .set('Authorization', token({ [roleClaim]: ['subscriber'], permissions }))
      .expect(404);
    await http()
      .get(path)
      .set(
        'Authorization',
        token({ [roleClaim]: ['subscriber', 'admin'], permissions }),
      )
      .expect(200);
  });

  it('does not send a linked user through first-login synchronization without email', async () => {
    await http().get('/users/me').set('Authorization', token()).expect(200);
    expect(profile).toHaveBeenCalledWith(userId);
    expect(sync).not.toHaveBeenCalled();
  });

  describe('AUTH-04 membership access', () => {
    const root = '/memberships/';
    const id = 'fixture-membership';
    const route = root + id;

    it('exposes only four catalog GET handlers and resolves the literal tiers route', async () => {
      const publicRoutes = Object.getOwnPropertyNames(
        MembershipController.prototype,
      )
        .map(
          (name) =>
            Object.getOwnPropertyDescriptor(
              MembershipController.prototype,
              name,
            )?.value as object,
        )
        .filter((method) => Reflect.getMetadata(IS_PUBLIC_KEY, method))
        .map((method) => [
          Reflect.getMetadata(METHOD_METADATA, method),
          Reflect.getMetadata(PATH_METADATA, method),
        ]);
      expect(publicRoutes).toEqual(
        [
          'tiers',
          'tiers/:id',
          'tiers/:tierId/services',
          'tiers/:tierId/services/:serviceId/quota',
        ].map((path) => [RequestMethod.GET, path]),
      );
      await http()
        .get(root + 'tiers?isActive=false')
        .expect(200, { tiers: [] });
      expect(tiers).toHaveBeenCalledWith(
        expect.objectContaining({ where: { isActive: true } }),
      );
    });

    it('requires authentication on all previously public non-catalog routes', async () => {
      for (const req of [
        () => http().post('/memberships'),
        () => http().get(root + 'user/' + userId),
        () => http().post(root + 'tiers'),
        () => http().get(route + '/quota/consultations'),
        () => http().put(route + '/quota/consultations/consume'),
        () => http().post(route + '/payments'),
        () => http().post(root + 'payments/p/complete'),
      ])
        await req().expect(401);
      expect(transaction).not.toHaveBeenCalled();
    });

    it('rejects a foreign create target and never trusts a role or permission in isolation', async () => {
      await http()
        .post('/memberships')
        .set('Authorization', token())
        .send({ tierId: 1, userId: otherId })
        .expect(403);
      for (const claims of [
        { [roleClaim]: ['system admin'] },
        {
          permissions: [
            'read:memberships',
            'create:tiers',
            'update:quotas',
            'complete:membership-payments',
          ],
        },
      ]) {
        const auth = token(claims);
        for (const req of [
          () => http().get(root + 'user/' + otherId),
          () => http().get(root + 'admin/list'),
          () => http().post(root + 'tiers'),
          () => http().put(route + '/quota/services/consume'),
          () => http().post(root + 'payments/p/complete'),
        ])
          await req().set('Authorization', auth).expect(403);
      }
      await http()
        .delete(route)
        .set('Authorization', token({ [roleClaim]: ['system admin'] }))
        .expect(403);
      await http()
        .get(root + 'user/' + otherId)
        .set(
          'Authorization',
          token({
            [roleClaim]: ['platform'],
            permissions: ['read:memberships'],
          }),
        )
        .expect(200);
      expect(membership.mock.calls.at(-1)?.[0].where.userId).toBe(otherId);
      expect(transaction).not.toHaveBeenCalled();
    });

    it('checks the authenticated owner before all private membership operations', async () => {
      const auth = token({
        permissions: ['update:memberships', 'read:memberships'],
      });
      const requests = [
        () => http().delete(route),
        () =>
          http()
            .post(route + '/renew')
            .send({ durationInMonths: 1 }),
        () =>
          http()
            .patch(route + '/auto-renew')
            .send({ autoRenew: true }),
        () =>
          http()
            .post(route + '/coupons/apply')
            .send({ couponCode: 'test' }),
        () => http().get(route + '/quota/consultations'),
        () =>
          http()
            .post(route + '/payments')
            .send({
              invoiceId: 'inv',
              provider: 'stripe',
              amount: 20,
              currency: 'SAR',
            }),
        () => http().get(route + '/service-usage'),
        () => http().get(route + '/service-usage/summary'),
        () => http().get(route + '/service-usage/s/remaining'),
        () =>
          http()
            .post(route + '/change-tier')
            .send({ newTierId: 2 }),
        () =>
          http()
            .post(route + '/upgrade')
            .send({ newTierId: 2 }),
        () =>
          http()
            .post(route + '/downgrade')
            .send({ newTierId: 1 }),
        () => http().get(route + '/change-history'),
        () =>
          http()
            .post(route + '/pause')
            .send({}),
        () =>
          http()
            .post(route + '/resume')
            .send({}),
        () =>
          http()
            .post(route + '/reactivate')
            .send({ durationInMonths: 1 }),
        () => http().get(route + '/status'),
      ];
      for (const req of requests)
        await req().set('Authorization', auth).expect(404);
      expect(lockMembership).toHaveBeenCalledTimes(requests.length);
      for (const [target, owner] of lockMembership.mock.calls) {
        expect(target).toBe(id);
        expect(owner).toBe(userId);
      }
    });

    it('does not let a usage body redirect the route to a different account', async () => {
      await http()
        .post(route + '/service-usage')
        .set(
          'Authorization',
          token({
            [roleClaim]: ['platform'],
            permissions: ['create:service-usage'],
          }),
        )
        .send({ membershipId: 'other', serviceId: 's' })
        .expect(403);
      // The platform fixture carries a non-catalog grant. Only a real grant reaches DTO validation.
      await http()
        .post(route + '/service-usage')
        .set(
          'Authorization',
          token({
            [roleClaim]: ['system_admin'],
            permissions: ['create:service-usage'],
          }),
        )
        .send({ membershipId: 'other', serviceId: 's' })
        .expect(400);
      await http()
        .post(route + '/pause')
        .set('Authorization', token())
        .send({ pausedBy: otherId })
        .expect(400);
      await http()
        .post(route + '/change-tier')
        .set('Authorization', token())
        .send({ membershipId: otherId, newTierId: 2 })
        .expect(400);
      await http()
        .post(root + 'tiers/1/services')
        .set(
          'Authorization',
          token({
            [roleClaim]: ['system admin'],
            permissions: ['create:tier-services'],
          }),
        )
        .send({ tierId: 2, serviceId: 's' })
        .expect(400);
      expect(transaction).not.toHaveBeenCalled();
    });
  });

  describe('AUTH-03 profile writes', () => {
    const admin = {
      [roleClaim]: ['system admin'],
      permissions: ['update:users'],
    };
    const target = '/users/' + otherId;

    it('allows only the authenticated profile on the self-service route', async () => {
      await http()
        .patch('/users/me')
        .set('Authorization', token())
        .send({ fullName: 'Self' })
        .expect(200);
      expect(updateProfile).toHaveBeenCalledWith(userId, { fullName: 'Self' });
    });

    it('requires both admin role and permission to edit the route target', async () => {
      const body = { fullName: 'Target' };
      await http().patch(target).send(body).expect(401);
      for (const claims of [
        {},
        { permissions: admin.permissions },
        { [roleClaim]: admin[roleClaim] },
      ]) {
        await http()
          .patch(target)
          .set('Authorization', token(claims))
          .send(body)
          .expect(403);
      }
      expect(updateProfile).not.toHaveBeenCalled();
      await http()
        .patch(target)
        .set('Authorization', token(admin))
        .send(body)
        .expect(200);
      expect(updateProfile).toHaveBeenCalledWith(otherId, body);
    });

    it.each([
      ['userId', otherId],
      ['id', userId],
      ['sub', sub],
      ['auth0Id', 'auth0|foreign'],
      ['email', 'other@example.org'],
      ['password', 'fixture-only'],
      ['roles', ['system admin']],
      ['permissions', ['update:users']],
      ['identities', []],
      ['profileStatus', 'active'],
      ['mobileVerified', true],
      ['emailVerified', true],
      ['walletBalance', 100],
      ['pointsBalance', 42],
      ['loyaltyTier', 'gold'],
      ['subscriptionTier', 'pro'],
      ['deletedAt', null],
    ] as const)(
      'rejects %s on both routes before any write',
      async (key, value) => {
        const body = { fullName: 'Unchanged', [key]: value };
        await http()
          .patch('/users/me')
          .set('Authorization', token())
          .send(body)
          .expect(400);
        await http()
          .patch(target)
          .set('Authorization', token(admin))
          .send({ ...body, [key]: key === 'userId' ? userId : value })
          .expect(400);
        expect(updateProfile).not.toHaveBeenCalled();
      },
    );

    it('rejects malformed and empty patches before persistence', async () => {
      for (const body of [
        {},
        { fullName: null },
        { gender: 'unknown' },
        { city: 'X' },
        { biography: 'short' },
        { photo: 'invalid' },
      ]) {
        await http()
          .patch('/users/me')
          .set('Authorization', token())
          .send(body)
          .expect(400);
      }
      expect(updateProfile).not.toHaveBeenCalled();
    });

    it('returns 404 if the target disappears before the write', async () => {
      updateProfile.mockResolvedValueOnce(null);
      await http()
        .patch(target)
        .set('Authorization', token(admin))
        .send({ fullName: 'Gone' })
        .expect(404);
    });
  });

  it('checks roles and permissions and supplies the local payment method owner', async () => {
    const body = { type: 'wallet', details: { walletId: 'test' } };
    const roles = ['user', 'subscriber'];
    const permissions = ['write:payment-methods'];
    for (const claims of [{ permissions }, { [roleClaim]: roles }]) {
      await http()
        .post('/payment-methods')
        .set('Authorization', token(claims))
        .send(body)
        .expect(403);
    }
    await http()
      .post('/payment-methods')
      .set('Authorization', token({ [roleClaim]: roles, permissions }))
      .send(body)
      .expect(201);
    expect(addMethod).toHaveBeenCalledTimes(1);
    expect(addMethod).toHaveBeenCalledWith(expect.objectContaining({ userId }));
  });

  it('attributes a multipart upload to the local user', async () => {
    await http()
      .post('/documents/upload')
      .set('Authorization', token())
      .attach('file', Buffer.from('fixture'), 'sample.txt')
      .expect(201);
    expect(upload).toHaveBeenCalledWith(
      expect.objectContaining({ uploadedBy: userId }),
    );
  });

  it('keeps subscriber and assigned-provider consultation views distinct across roles', async () => {
    const auth = token({
      [roleClaim]: ['provider', 'subscriber'],
      permissions: ['consultation:read', 'consultation:create'],
    });
    await http()
      .get('/consultation-requests')
      .query({ subscriberId: otherId })
      .set('Authorization', auth)
      .expect(200);
    expect(list).toHaveBeenLastCalledWith(
      expect.objectContaining({ userId }),
      expect.objectContaining({ subscriberId: otherId }),
      expect.anything(),
    );
    await http()
      .get('/consultation-requests/assigned/me')
      .set('Authorization', auth)
      .expect(200);
    expect(list).toHaveBeenLastCalledWith(
      expect.objectContaining({ userId }),
      expect.anything(),
      expect.anything(),
      'assigned',
    );
    await http()
      .post('/consultation-requests')
      .set('Authorization', auth)
      .send({
        consultationType: 'legal_advice',
        subject: 'Contract',
        description: 'Review a sample contract for ambiguity.',
      })
      .expect(201);
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({ userId }),
      expect.objectContaining({ consultationType: 'legal_advice' }),
    );
  });

  it.each([
    ['litigation-cases', 'subscriber', 'case:read', 404] as const,
    ['legal-opinion-requests', 'client', 'opinion:read', 404] as const,
  ])(
    'denies an unrelated reader on an unassigned %s record',
    async (path, role, permission, status) => {
      const auth = token({ [roleClaim]: [role], permissions: [permission] });
      await http()
        .get('/' + path + '/' + otherId)
        .set('Authorization', auth)
        .expect(status);
    },
  );

  it('keeps the authenticated actor and route ID authoritative for case updates', async () => {
    const auth = token({
      [roleClaim]: ['subscriber'],
      permissions: ['case:update'],
    });
    await http()
      .put('/litigation-cases/' + otherId)
      .set('Authorization', auth)
      .send({ caseId: userId, userId: otherId })
      .expect(400);
    expect(updateCase).not.toHaveBeenCalled();
    const input = { title: 'Updated litigation case' };
    await http()
      .put('/litigation-cases/' + otherId)
      .set('Authorization', auth)
      .send(input)
      .expect(200);
    expect(updateCase).toHaveBeenCalledWith(
      expect.objectContaining({ userId }),
      otherId,
      expect.objectContaining(input),
    );
  });

  it('requires the owner session and explicit all-app confirmation for restoration', async () => {
    const service = app.get(IdentityChallengeUseCase);
    const list = jest.spyOn(service, 'listRevoked').mockResolvedValue([]);
    const start = jest.spyOn(service, 'begin').mockResolvedValue({
      browserSecret: 'bound',
      response: {
        id: 'request',
        targetIdentityId: 'removed',
        proofIdentityId: 'current',
        operation: 'relink',
        requestedProvider: 'apple',
        status: 'pending',
        expiresAt: new Date(),
        authorizationUrl: issuer + 'authorize',
      },
    });
    const confirm = jest.spyOn(service, 'confirmRelink').mockResolvedValue({
      id: 'removed',
      provider: 'apple',
      isPrimary: false,
    });
    const path = '/users/me/identities/removed/relink';
    const finish = '/users/me/identity-challenges/request/confirm-relink';
    const revoked = '/users/me/identities/revoked';
    try {
      await http().get(revoked).expect(401);
      await http().post(path).expect(401);
      await http().post(finish).expect(401);
      const auth = token();
      await http()
        .get(revoked)
        .set('Authorization', auth)
        .expect('Cache-Control', 'no-store')
        .expect(200);
      await http()
        .post(path)
        .set('Authorization', auth)
        .expect('Set-Cookie', /verification=bound/)
        .expect(201);
      const session = list.mock.calls[0][0];
      expect(session.userId).toBe(userId);
      expect(start).toHaveBeenCalledWith(session, 'removed', {
        operation: 'relink',
      });
      for (const body of [
        { intent: 'relink' },
        { intent: 'link', sessionScope: 'all_apps' },
        { intent: 'relink', sessionScope: true },
      ]) {
        await http()
          .post(finish)
          .set('Authorization', auth)
          .send(body)
          .expect(400);
      }
      expect(confirm).not.toHaveBeenCalled();
      await http()
        .post(finish)
        .set('Authorization', auth)
        .send({ intent: 'relink', sessionScope: 'all_apps' })
        .expect(201);
      expect(confirm).toHaveBeenCalledWith(session, 'request');
    } finally {
      jest.restoreAllMocks();
    }
  });

  it('rejects a new signed token from an old session even with a recent login claim', async () => {
    const adapter = app.get<IdentityResolver>(IDENTITY_RESOLVER);
    jest
      .spyOn(adapter, 'activeGrants')
      .mockResolvedValue([{ name: 'user', permissions: [] }]);
    const now = Math.floor(Date.now() / 1000);
    const restoredAt = new Date((now - 40) * 1000);
    links.mockResolvedValue([{ ...link(), linkedAt: restoredAt, restoredAt }]);
    const login = 'https://exoln.com/login_at';
    const session = 'https://exoln.com/session_started_at';
    const fresh = { [login]: now - 10, [session]: now - 11, iat: now };
    try {
      for (const override of [
        { [session]: undefined },
        { [session]: now - 40 },
        { [session]: now - 100 },
        { [login]: now - 100 },
      ]) {
        await http()
          .get('/users/me')
          .set('Authorization', token({ ...fresh, ...override }))
          .expect(403);
      }
      for (const override of [{ iat: now - 100 }, { [session]: String(now) }]) {
        await http()
          .get('/users/me')
          .set('Authorization', token({ ...fresh, ...override }))
          .expect(401);
      }
      await http()
        .get('/users/me')
        .set('Authorization', token(fresh))
        .expect(200);
    } finally {
      jest.restoreAllMocks();
    }
  });

  it('keeps the optional client disabled and exposes only public settings when enabled', async () => {
    const previous = process.env;
    process.env = {
      ...previous,
      AUTH0_SETTINGS_CLIENT_ID: '',
      AUTH0_RELINK_CLIENT_ID: '',
      AUTH0_CLIENT_ID: 'management',
      AUTH0_REAUTH_CLIENT_ID: 'reauth',
      AUTH0_REAUTH_CLIENT_SECRET: 'never-expose',
      AUTH0_REAUTH_CALLBACK_URL: 'https://api.invalid/auth/identity/callback',
      AUTH0_REAUTH_CONNECTIONS: '{"apple":"apple","unknown":"never-expose"}',
    };
    const path = '/account/login-methods';
    try {
      await http().get(path).expect(404);
      process.env.AUTH0_SETTINGS_CLIENT_ID = 'reauth';
      await http()
        .get(path + '/config')
        .expect(503);
      process.env.AUTH0_SETTINGS_CLIENT_ID = 'public-spa';
      const shell = await http()
        .get(path)
        .expect(200)
        .expect('Content-Type', /text\/html/)
        .expect('Cache-Control', 'no-store')
        .expect('Cross-Origin-Opener-Policy', 'same-origin-allow-popups')
        .expect('Content-Security-Policy', /frame-ancestors 'none'/);
      expect(shell.text).toContain('Login methods');
      const config = await http()
        .get(path + '/config')
        .expect(200);
      expect(config.body).toEqual({
        domain: issuer.slice(0, -1),
        clientId: 'public-spa',
        audience: 'test-api',
        origin: 'https://api.invalid',
        providers: [{ id: 'apple', label: 'Apple' }],
        relink: false,
      });
      await http()
        .get(path + '/client.js')
        .expect(200)
        .expect('Content-Type', /javascript/);
      await http()
        .get(path + '/auth0.js')
        .expect(200)
        .expect('Content-Type', /javascript/);
      await http()
        .get(path + '/styles.css')
        .expect(200)
        .expect('Content-Type', /css/);
    } finally {
      process.env = previous;
    }
  });
  it('returns current and sign-in flags without exposing internal subjects', async () => {
    const store = app.get(IdentityStore);
    const base = {
      id: 'existing',
      provider: 'apple' as const,
      providerUserId: sub,
      isPrimary: true,
      displayName: null,
      email: null,
      createdAt: new Date(),
      lastLoginAt: null,
      linkedAt: null,
    };
    const stub = jest.spyOn(store, 'listActive').mockResolvedValue([
      base,
      {
        ...base,
        id: 'new',
        providerUserId: 'apple|new',
        isPrimary: false,
        linkedAt: new Date(),
      },
    ]);
    try {
      const response = await http()
        .get('/users/me/identities')
        .set('Authorization', token())
        .expect(200)
        .expect('Cache-Control', 'no-store');
      expect(response.body).toMatchObject({
        identities: [
          { isCurrent: true, requiresSignIn: false },
          { isCurrent: false, requiresSignIn: true },
        ],
      });
      expect(response.text).not.toContain(sub);
      expect(response.text).not.toContain('apple|new');
    } finally {
      stub.mockRestore();
    }
  });
  it('sends browser callbacks to a fixed clean page without forwarding credentials or disclosing proof status', async () => {
    const service = app.get(IdentityChallengeUseCase);
    const callback = jest
      .spyOn(service, 'callback')
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new ForbiddenException());
    try {
      for (let i = 0; i < 2; i++) {
        await http()
          .get(
            '/auth/identity/callback?code=private&state=secret&returnTo=https://untrusted.invalid/',
          )
          .set('Accept', 'text/html')
          .expect(303)
          .expect('Location', '/auth/identity/return')
          .expect('Cache-Control', 'no-store');
      }
      const response = await http().get('/auth/identity/return').expect(200);
      expect(response.text).toContain('original window');
      expect(response.text).not.toContain('private');
    } finally {
      callback.mockRestore();
    }
  });
});
