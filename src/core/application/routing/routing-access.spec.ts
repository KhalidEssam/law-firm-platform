import { ForbiddenException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import {
  requireDispatch,
  requireRouting,
  requireAutomation,
  workloadReads,
} from './routing-access.policy';
import { RequestType } from '../../domain/routing/value-objects/request-type.vo';
import { ProviderTarget } from '../../domain/routing/value-objects/provider-target.vo';
import { RoutingRule } from '../../domain/routing/entities/routing-rule.entity';
import { afterCommit, deferUntilCommit } from '../after-commit';
import { validateRule } from './use-cases/routing-rule.use-cases';

const actor = (role: string, ...permissions: string[]) => ({
  userId: randomUUID(),
  status: 'active' as const,
  roles: [role],
  permissions,
});
describe('ACCESS-02 routing policy', () => {
  it.each([
    [RequestType.CONSULTATION, 'consultation:assign'],
    [RequestType.LEGAL_OPINION, 'opinion:assign'],
    [RequestType.LITIGATION, 'case:assign'],
    [RequestType.CALL, 'call:assign'],
    [RequestType.SERVICE, 'service:assign'],
  ] as const)(
    'intersects routing and feature authority for %s',
    (type, permission) => {
      const admin = actor('admin', 'routing:assign', permission);
      requireDispatch(admin, type, false);
      expect(() => requireDispatch(admin, type, true)).toThrow(
        ForbiddenException,
      );
      requireDispatch(
        actor('admin', 'routing:reassign', permission),
        type,
        true,
      );
      for (const principal of [
        actor('admin', 'routing:assign'),
        actor('admin', permission),
        actor('provider', 'routing:assign', permission),
        { ...admin, status: 'pending' as const },
      ]) {
        expect(() => requireDispatch(principal, type, false)).toThrow(
          ForbiddenException,
        );
      }
    },
  );
  it.each(['activate', 'delete'] as const)(
    'requires the system administrator role for %s',
    (action) => {
      expect(() =>
        requireRouting(actor('admin', 'routing:' + action), action),
      ).toThrow(ForbiddenException);
      requireRouting(actor('system_admin', 'routing:' + action), action);
    },
  );
  it.each(workloadReads)('denies combined workloads without %s', (grant) => {
    expect(() =>
      requireRouting(
        actor(
          'admin',
          'routing:workload',
          ...workloadReads.filter((g) => g !== grant),
        ),
        'workload',
      ),
    ).toThrow(ForbiddenException);
  });
  it('separates automated service routing from human dispatch', () => {
    const worker = actor('system', 'routing:automate', 'service:assign');
    requireAutomation(worker, RequestType.SERVICE);
    expect(() => requireAutomation(worker, RequestType.CALL)).toThrow(
      ForbiddenException,
    );
    expect(() => requireDispatch(worker, RequestType.SERVICE, false)).toThrow(
      ForbiddenException,
    );
    expect(() =>
      requireAutomation(
        actor('system_admin', ...worker.permissions),
        RequestType.SERVICE,
      ),
    ).toThrow(ForbiddenException);
  });
  it('rejects unsupported legacy conditions before dispatch', () => {
    const rule = RoutingRule.create({
      name: 'Legacy',
      requestType: 'service',
      routingStrategy: 'round_robin',
      isActive: true,
      conditions: { customRules: [] },
    });
    expect(rule.isActive).toBe(false);
    expect(() => validateRule(rule)).toThrow('Invalid routing configuration');
  });
  it('rejects malformed legacy targets that would otherwise match everyone', () => {
    const rule = RoutingRule.create({
      name: 'Legacy',
      requestType: 'service',
      routingStrategy: 'load_balanced',
      targetProviders: [] as never,
    });
    expect(() => validateRule(rule)).toThrow('Invalid routing configuration');
  });
  it('enforces every restriction even when a user ID is explicitly listed', () => {
    const id = randomUUID();
    const target = new ProviderTarget({
      providerIds: [id],
      maxActiveRequests: 1,
      minRating: 4,
      requireCertification: true,
      specializations: ['civil'],
      regions: ['Riyadh'],
      minExperienceYears: 3,
    });
    const provider = {
      id,
      isActive: true,
      canAcceptRequests: true,
      activeRequestCount: 0,
      rating: 5,
      verifiedExpertise: [{ name: 'civil', years: 4 }],
      isCertified: true,
      experienceYears: 4,
      region: 'Riyadh',
      specializations: ['civil'],
    };
    expect(target.isEligible(provider)).toBe(true);
    for (const patch of [
      { id: randomUUID() },
      { isActive: false },
      { activeRequestCount: 1 },
      { canAcceptRequests: false },
      { rating: 3 },
      { verifiedExpertise: [{ name: 'criminal', years: 6 }] },
      {
        verifiedExpertise: [
          { name: 'civil', years: 1 },
          { name: 'criminal', years: 7 },
        ],
      },
      { isCertified: false },
      { experienceYears: 2 },
      { region: 'other' },
      { specializations: [] },
    ]) {
      expect(target.isEligible({ ...provider, ...patch })).toBe(false);
    }
  });
  it('flushes notifications only after a successful outer commit', async () => {
    const sent = jest.fn().mockResolvedValue(undefined);
    await expect(
      deferUntilCommit(async () => {
        await afterCommit(sent);
        throw new Error('rollback');
      }),
    ).rejects.toThrow('rollback');
    await deferUntilCommit(async () => {
      await afterCommit(sent);
      expect(sent).not.toHaveBeenCalled();
    });
    expect(sent).toHaveBeenCalledTimes(1);
  });
});
