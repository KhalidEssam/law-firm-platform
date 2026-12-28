import { RequestType } from '../../../domain/routing/value-objects/request-type.vo';
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { ConsultationAccessPolicy } from './consultation-access.policy';
import type { AuthorizationActor } from '../../auth/authorization-actor';
import type { ConsultationTransaction } from '../../../domain/consultation/ports/consultation-request.repository';
import {
  ConsultationStatus,
  mapConsultationStatusToPrisma,
  mapPrismaStatusToConsultationStatus,
} from '../../../domain/consultation/value-objects/consultation-request-domain';
import { AssignConsultationToProviderUseCase } from '../use-cases/status/assign-to-provider.use-case';
import { CreateConsultationWithMembershipUseCase } from '../use-cases/membership-aware-consultation.use-cases';
import { GetConsultationsByUrgencyUseCase } from '../use-cases/sla-aware-consultation.use-cases';
import {
  RoutingAssignments,
  AutoAssignRequestUseCase,
} from '../../routing/use-cases/auto-assign.use-cases';

function principal(roles: string[], ...actions: string[]): AuthorizationActor {
  return {
    userId: 'local-user',
    roles,
    status: 'active',
    permissions: actions.map((action) => 'consultation:' + action),
  };
}
function setup() {
  const findScoped = jest.fn().mockResolvedValue(null);
  const findAll = jest.fn().mockResolvedValue({ data: [] });
  const lockProvider = jest.fn().mockResolvedValue(true);
  const tx = {
    findScoped,
    findAll,
    lockProvider,
  } as unknown as ConsultationTransaction;
  const transaction = jest.fn(async (work) => work(tx));
  const policy = new ConsultationAccessPolicy({ transaction });
  return { policy, findScoped, findAll, lockProvider, transaction };
}

describe('Consultation access without HTTP guards', () => {
  it.each([
    principal(['admin']),
    principal(['manager'], 'read'),
    { ...principal(['subscriber'], 'read'), userId: ' ' },
    { ...principal(['provider'], 'read'), status: 'suspended' },
    undefined,
  ])(
    'rejects invalid actor or authority %j before touching the database',
    async (actor) => {
      const { policy, transaction } = setup();
      await expect(
        policy.get(actor as AuthorizationActor, 'record'),
      ).rejects.toThrow(ForbiddenException);
      expect(transaction).not.toHaveBeenCalled();
    },
  );

  it.each([
    ['subscriber', 'subscriberId'],
    ['provider', 'assignedProviderId'],
  ])('pins %s scope even with a forged filter', async (role, field) => {
    const { policy, findAll } = setup();
    await policy.list(principal([role], 'read'), {
      [field]: 'another',
      searchTerm: 'contract',
    });
    expect(findAll).toHaveBeenCalledWith(
      { [field]: 'local-user', searchTerm: 'contract' },
      undefined,
    );
  });

  it('keeps dual-role access specific to the operation', async () => {
    const { policy, findScoped } = setup();
    const actor = principal(
      ['subscriber', 'provider'],
      'read',
      'update',
      'rate',
      'cancel',
    );
    for (const [action, kind] of [
      ['read', 'participant'],
      ['update', 'provider'],
      ['rate', 'subscriber'],
      ['cancel', 'subscriber'],
    ] as const) {
      const work = jest.fn();
      await expect(
        policy.withRecord(actor, 'id', action, work),
      ).rejects.toThrow(NotFoundException);
      expect(findScoped).toHaveBeenLastCalledWith(
        'id',
        { kind, userId: actor.userId },
        action !== 'read',
      );
      expect(work).not.toHaveBeenCalled();
    }
  });

  it('does not give an admin a rating bypass', async () => {
    const { policy, findScoped } = setup();
    await expect(
      policy.withRecord(
        principal(['admin', 'subscriber'], 'rate'),
        'id',
        'rate',
        jest.fn(),
      ),
    ).rejects.toThrow(NotFoundException);
    expect(findScoped).toHaveBeenCalledWith(
      'id',
      { kind: 'subscriber', userId: 'local-user' },
      true,
    );
  });

  it('blocks a provider whose organization membership has been revoked', async () => {
    const { policy, findAll, lockProvider } = setup();
    lockProvider.mockResolvedValue(false);
    await expect(policy.list(principal(['provider'], 'read'))).rejects.toThrow(
      NotFoundException,
    );
    expect(findAll).not.toHaveBeenCalled();
  });

  it('prevents staff-only views from becoming unscoped lists for ordinary users', async () => {
    const { policy, transaction } = setup();
    const actor = principal(
      ['subscriber'],
      'read',
      'view-statistics',
      'update-sla',
    );
    await expect(policy.list(actor, {}, undefined, 'assigned')).rejects.toThrow(
      ForbiddenException,
    );
    await expect(policy.statistics(actor)).rejects.toThrow(ForbiddenException);
    await expect(policy.activeIds(actor)).rejects.toThrow(ForbiddenException);
    expect(transaction).not.toHaveBeenCalled();
  });

  it('checks the actor before membership validation or usage tracking', async () => {
    const validateMembershipForService = jest.fn();
    const useCase = new CreateConsultationWithMembershipUseCase(
      { validateMembershipForService } as never,
      {} as never,
    );
    await expect(
      useCase.execute(principal(['provider'], 'create'), {
        consultationType: 'legal_advice',
        subject: 'Contract',
        description: 'Please review the attached contract.',
      }),
    ).rejects.toThrow(ForbiddenException);
    expect(validateMembershipForService).not.toHaveBeenCalled();
  });

  it('scopes the urgency view to the current provider', async () => {
    const { policy, findAll } = setup();
    await new GetConsultationsByUrgencyUseCase(policy, {} as never).execute(
      principal(['provider'], 'read'),
      { providerId: 'someone-else' },
    );
    expect(findAll).toHaveBeenCalledWith(
      expect.objectContaining({ assignedProviderId: 'local-user' }),
      expect.anything(),
    );
  });

  it('denies manager or missing authority before routing consults rules', async () => {
    const { policy, transaction } = setup();
    const assign = new AssignConsultationToProviderUseCase(policy, {} as never);
    const routing = new AutoAssignRequestUseCase(
      new RoutingAssignments(
        assign,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
      ),
      {} as never,
      {} as never,
    );
    for (const actor of [
      undefined,
      principal(['manager'], 'assign'),
      principal(['admin']),
    ]) {
      await expect(
        routing.execute(actor as AuthorizationActor, {
          requestType: RequestType.CONSULTATION,
          requestId: 'id',
        }),
      ).rejects.toThrow(ForbiddenException);
    }
    expect(transaction).not.toHaveBeenCalled();
  });

  it('routes using the persisted context and the same authorized assignment command', async () => {
    const authority = principal(['admin'], 'assign');
    const actor = {
      ...authority,
      permissions: [...authority.permissions, 'routing:assign'],
    };
    const assign = {
      routingContext: jest.fn().mockResolvedValue({
        subscriberId: 'owner',
        urgency: 'normal',
        category: 'contracts',
      }),
      execute: jest.fn(),
    };
    const matchesRequest = jest.fn().mockReturnValue(true);
    const provider = { id: 'provider-user' };
    const rule = {
      toObject: () => ({
        name: 'Test',
        requestType: 'consultation',
        routingStrategy: 'load_balanced',
        priority: 1,
        conditions: {},
        targetProviders: {},
      }),
      matchesRequest,
      supportsAutoAssignment: () => true,
      getEligibleProviders: () => [provider],
      selectProvider: () => provider,
    };
    const rules = {
      transaction: (work: () => Promise<unknown>) => work(),
      lockRule: async () => null,
      findActiveByRequestType: async () => [rule],
    };
    const data = {
      providers: async () => [provider],
      assignRequestToProvider: jest.fn(),
    };
    const routing = new AutoAssignRequestUseCase(
      new RoutingAssignments(
        assign as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
      ),
      rules as never,
      data as never,
    );
    const forged = {
      requestId: 'id',
      requestType: RequestType.CONSULTATION,
      subscriberId: 'forged',
      urgency: 'urgent',
      category: 'other',
    } as const;
    await routing.execute(actor, forged);
    expect(assign.routingContext).toHaveBeenCalledWith(actor, 'id');
    expect(matchesRequest).toHaveBeenCalledWith(
      expect.objectContaining({
        subscriberId: 'owner',
        urgency: 'normal',
        category: 'contracts',
      }),
    );
    expect(assign.execute).toHaveBeenCalledWith(actor, 'id', provider.id);
    expect(data.assignRequestToProvider).not.toHaveBeenCalled();
  });

  it('preserves the legacy responded status through a database round trip', () => {
    expect(
      mapPrismaStatusToConsultationStatus(
        mapConsultationStatusToPrisma(ConsultationStatus.RESPONDED),
      ),
    ).toBe(ConsultationStatus.RESPONDED);
  });
});
