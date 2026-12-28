import { RequestType } from '../../domain/routing/value-objects/request-type.vo';
import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import type { AuthorizationActor } from '../auth/authorization-actor';
import type { OpinionTransaction } from '../../domain/legal-opinion/port/legal-opinion.uow';
import { LegalOpinionAccessPolicy } from './legal-opinion-access.policy';
import { AssignToLawyerUseCase } from './use-cases/assign-to-lawyer.use-case';
import {
  RoutingAssignments,
  AutoAssignRequestUseCase,
} from '../routing/use-cases/auto-assign.use-cases';
import { CheckLegalOpinionQuotaUseCase } from './use-cases/membership-aware-legal-opinion.use-cases';
import { OpinionDocuments } from './opinion-documents';

function actor(roles: string[], ...permissions: string[]): AuthorizationActor {
  return {
    userId: 'local-id',
    status: 'active',
    roles,
    permissions: permissions.map((p) => 'opinion:' + p),
  };
}
function setup() {
  const find = jest.fn().mockResolvedValue(null),
    list = jest.fn(),
    save = jest.fn(),
    audit = jest.fn(),
    eligible = jest.fn(),
    settlementMatches = jest.fn();
  const tx = {
    find,
    list,
    eligible,
    save,
    audit,
    settlementMatches,
  } as unknown as OpinionTransaction;
  const transaction = jest.fn(async (work) => work(tx));
  const access = new LegalOpinionAccessPolicy({ transaction });
  return {
    access,
    transaction,
    find,
    list,
    eligible,
    save,
    audit,
    settlementMatches,
  };
}
describe('Legal opinion authorization without HTTP guards', () => {
  it.each([
    undefined,
    actor(['manager'], 'read'),
    actor(['client']),
    { ...actor(['client'], 'read'), userId: '' },
    { ...actor(['admin'], 'read'), status: 'suspended' },
  ])('denies invalid authority %j before doing any reads', async (who) => {
    const { access, transaction } = setup();
    await expect(
      access.get(who as AuthorizationActor, 'record'),
    ).rejects.toThrow(ForbiddenException);
    expect(transaction).not.toHaveBeenCalled();
  });
  it.each(['mine', 'assigned'] as const)(
    'pins the %s scope before applying filters',
    async (view) => {
      const { access, list } = setup();
      const who = actor(['client', 'lawyer'], 'read');
      const key = view === 'mine' ? 'clientId' : 'assignedLawyerId';
      await access.list(who, view, { [key]: 'other' });
      expect(list).toHaveBeenCalledWith(
        expect.objectContaining({
          kind: view === 'mine' ? 'client' : 'professional',
          userId: who.userId,
        }),
        { [key]: who.userId },
      );
    },
  );
  it('authorizes each role separately when a client is also a lawyer', async () => {
    const { access, find } = setup();
    const both = actor(['client', 'lawyer'], 'read', 'update');
    await expect(access.get(both, 'record')).rejects.toThrow(NotFoundException);
    expect(find).toHaveBeenLastCalledWith(
      'record',
      expect.objectContaining({ kind: 'participant' }),
      false,
    );
    for (const [action, kind] of [
      ['submit', 'client'],
      ['research', 'professional'],
    ] as const) {
      await expect(access.change(both, 'record', { action })).rejects.toThrow(
        NotFoundException,
      );
      expect(find).toHaveBeenLastCalledWith(
        'record',
        expect.objectContaining({ kind }),
        true,
      );
    }
  });
  it('denies unrestricted lists and statistics to managers with grants', async () => {
    const { access, transaction } = setup();
    const manager = actor(['manager'], 'read', 'manage', 'assign');
    await expect(access.statistics(manager)).rejects.toThrow(
      ForbiddenException,
    );
    await expect(access.list(manager, 'list')).rejects.toThrow(
      ForbiddenException,
    );
    await expect(
      access.change(manager, 'id', { action: 'assign', target: 'lawyer' }),
    ).rejects.toThrow(ForbiddenException);
    await expect(
      access.change(manager, 'id', { action: 'complete' }),
    ).rejects.toThrow(ForbiddenException);
    expect(transaction).not.toHaveBeenCalled();
  });
  it('requires a delete grant even for administrators', async () => {
    const { access, transaction } = setup();
    await expect(
      access.change(actor(['admin'], 'manage'), 'id', { action: 'delete' }),
    ).rejects.toThrow(ForbiddenException);
    expect(transaction).not.toHaveBeenCalled();
  });
  it('holds legacy records for reconciliation', async () => {
    const { access, find, save, audit } = setup();
    find.mockResolvedValue({
      status: { getValue: () => 'reconciliation_required' },
    });
    await expect(
      access.change(actor(['admin'], 'manage'), 'id', { action: 'complete' }),
    ).rejects.toThrow(ConflictException);
    expect(save).not.toHaveBeenCalled();
    expect(audit).not.toHaveBeenCalled();
  });
  it('requires verified evidence even for a previously marked payment', async () => {
    const { access, find, save, settlementMatches } = setup();
    const record = {
      status: { getValue: () => 'internal_review' },
      isPaid: true,
      paymentReference: 'ref',
    };
    find.mockResolvedValue(record);
    settlementMatches.mockResolvedValue(false);
    await expect(
      access.change(actor(['admin'], 'manage'), 'id', { action: 'complete' }),
    ).rejects.toThrow(ConflictException);
    expect(settlementMatches).toHaveBeenCalledWith(record, 'ref');
    expect(save).not.toHaveBeenCalled();
  });
  it('does not authorize a client upload on behalf of another actor', async () => {
    const { access, transaction } = setup();
    await expect(
      new OpinionDocuments(access).upload(
        actor(['client'], 'update'),
        'record',
        { uploadedBy: 'other' } as never,
      ),
    ).rejects.toThrow(ForbiddenException);
    expect(transaction).not.toHaveBeenCalled();
  });
  it('denies quota lookup before calling membership services', async () => {
    const validateMembershipForService = jest.fn();
    await expect(
      new CheckLegalOpinionQuotaUseCase({
        validateMembershipForService,
      } as never).execute(actor(['provider'], 'create')),
    ).rejects.toThrow(ForbiddenException);
    expect(validateMembershipForService).not.toHaveBeenCalled();
  });
  it('rejects missing routing authority before consulting the rules', async () => {
    const { access, transaction } = setup();
    const assign = new AssignToLawyerUseCase(access, {} as never);
    const routing = new AutoAssignRequestUseCase(
      new RoutingAssignments(
        {} as never,
        assign,
        {} as never,
        {} as never,
        {} as never,
      ),
      {} as never,
      {} as never,
    );
    for (const who of [
      undefined,
      actor(['manager'], 'assign'),
      actor(['admin']),
    ])
      await expect(
        routing.execute(who as AuthorizationActor, {
          requestType: RequestType.LEGAL_OPINION,
          requestId: 'id',
        }),
      ).rejects.toThrow(ForbiddenException);
    expect(transaction).not.toHaveBeenCalled();
  });
  it('routes using the persisted client and the authorized command', async () => {
    const authority = actor(['admin'], 'assign');
    const admin = {
      ...authority,
      permissions: [...authority.permissions, 'routing:assign'],
    };
    const opinion = {
      routingContext: jest.fn().mockResolvedValue({
        subscriberId: 'owner',
        urgency: 'standard',
        category: 'legal_analysis',
      }),
      execute: jest.fn(),
    };
    const matchesRequest = jest.fn().mockReturnValue(true);
    const provider = { id: 'professional' };
    const rule = {
      toObject: () => ({
        name: 'Test',
        requestType: 'legal_opinion',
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
        {} as never,
        opinion as never,
        {} as never,
        {} as never,
        {} as never,
      ),
      rules as never,
      data as never,
    );
    const forged = {
      requestType: RequestType.LEGAL_OPINION,
      requestId: 'id',
      subscriberId: 'other',
      urgency: 'urgent',
    } as const;
    await routing.execute(admin, forged);
    expect(matchesRequest).toHaveBeenCalledWith(
      expect.objectContaining({ subscriberId: 'owner', urgency: 'standard' }),
    );
    expect(opinion.execute).toHaveBeenCalledWith(admin, 'id', 'professional');
    expect(data.assignRequestToProvider).not.toHaveBeenCalled();
  });
});
