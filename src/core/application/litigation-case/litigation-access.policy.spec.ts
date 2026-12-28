import { RequestType } from '../../domain/routing/value-objects/request-type.vo';
import {
  ForbiddenException,
  NotFoundException,
  BadRequestException,
  Logger,
} from '@nestjs/common';
import type { AuthorizationActor } from '../auth/authorization-actor';
import type { LitigationTransaction } from '../../domain/litigation-case/ports/litigation.uow';
import type { LitigationCase } from '../../domain/litigation-case/entities/litigation-case.entity';
import {
  RoutingAssignments,
  AutoAssignRequestUseCase,
} from '../routing/use-cases/auto-assign.use-cases';
import { LitigationAccessPolicy } from './litigation-access.policy';
import { LitigationNotifications } from './use-cases/notification-aware-litigation.use-cases';
import { AssignProviderUseCase } from './use-cases/litigation-case.use-cases';
import { LitigationDocuments } from './litigation-documents';
import {
  CheckLitigationQuotaUseCase,
  CloseLitigationWithUsageTrackingUseCase,
} from './use-cases/membership-aware-litigation.use-cases';
import { PaymentStatusMapper } from '../../../infrastructure/mappers/enum.mapper';
import { PaymentStatusEnum } from '../../domain/litigation-case/value-objects/litigation-case.vo';

function actor(roles: string[], ...permissions: string[]): AuthorizationActor {
  return {
    userId: 'local-id',
    status: 'active',
    roles,
    permissions: permissions.map((p) => 'case:' + p),
  };
}
function setup() {
  const find = jest.fn().mockResolvedValue(null),
    save = jest.fn(),
    audit = jest.fn(),
    send = jest.fn(),
    eligible = jest.fn(),
    settlement = jest.fn(),
    history = jest.fn();
  const tx = {
    find,
    save,
    audit,
    eligible,
    settlement,
    history,
  } as unknown as LitigationTransaction;
  const transaction = jest.fn(async (work) => work(tx));
  const access = new LitigationAccessPolicy({ transaction }, { send } as never);
  return { access, transaction, find, save, audit, send, eligible, history };
}
describe('Litigation case authority', () => {
  it('rejects inactive actors and absent or mismatched grants before any lookup', async () => {
    const { access, transaction } = setup();
    for (const who of [
      actor(['admin']),
      actor(['partner'], 'read'),
      actor(['manager'], 'read'),
      actor(['provider manager'], 'read'),
      { ...actor(['admin'], 'read'), status: 'pending' as const },
      { ...actor(['subscriber'], 'read'), userId: ' ' },
    ]) {
      await expect(access.get(who, 'id')).rejects.toThrow(ForbiddenException);
    }
    await expect(
      access.change(actor(['admin'], 'update'), 'id', { action: 'cancel' }),
    ).rejects.toThrow(ForbiddenException);
    await expect(
      access.statistics(actor(['subscriber'], 'read')),
    ).rejects.toThrow(ForbiddenException);
    await expect(
      access.change(actor(['platform'], 'delete'), 'id', { action: 'delete' }),
    ).rejects.toThrow(ForbiddenException);
    expect(transaction).not.toHaveBeenCalled();
  });
  it('keeps owner, professional and staff operations distinct on a mixed account', async () => {
    const { access, find, save, send } = setup();
    const who = actor(['subscriber', 'provider', 'admin'], 'read', 'update');
    await expect(
      access.change(who, 'id', { action: 'accept', version: 1 }),
    ).rejects.toThrow(NotFoundException);
    expect(find).toHaveBeenLastCalledWith(
      'id',
      expect.objectContaining({ kind: 'owner', userId: who.userId }),
      true,
    );
    await expect(
      access.change(who, 'id', { action: 'quote', input: {} as never }),
    ).rejects.toThrow(NotFoundException);
    expect(find).toHaveBeenLastCalledWith(
      'id',
      expect.objectContaining({ kind: 'professional', userId: who.userId }),
      true,
    );
    await expect(
      access.get(actor(['subscriber', 'lawyer'], 'read'), 'id'),
    ).rejects.toThrow(NotFoundException);
    expect(find).toHaveBeenLastCalledWith(
      'id',
      expect.objectContaining({ kind: 'participant' }),
      false,
    );
    expect(save).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });
  it('rejects forged identity fields even in direct calls', async () => {
    const { access, transaction } = setup();
    await expect(
      access.create(actor(['subscriber'], 'create'), {
        subscriberId: 'someone',
        title: 'A civil proceeding',
        caseType: 'civil',
        description: 'A'.repeat(60),
      } as never),
    ).rejects.toThrow(BadRequestException);
    expect(transaction).not.toHaveBeenCalled();
  });
  it('requires actor and assignment permission before looking at routing rules', async () => {
    const { access, transaction } = setup();
    const route = new AutoAssignRequestUseCase(
      new RoutingAssignments(
        {} as never,
        {} as never,
        new AssignProviderUseCase(access),
        {} as never,
        {} as never,
      ),
      {} as never,
      {} as never,
    );
    for (const who of [
      undefined,
      actor(['admin']),
      actor(['manager'], 'assign'),
    ]) {
      await expect(
        route.execute(who as AuthorizationActor, {
          requestType: RequestType.LITIGATION,
          requestId: 'id',
        }),
      ).rejects.toThrow(ForbiddenException);
    }
    expect(transaction).not.toHaveBeenCalled();
  });
  it('uses only persisted routing criteria and dispatches the authorized assignment', async () => {
    const { access, find, save, eligible, send, audit } = setup();
    const stored = {
      id: 'id',
      caseType: 'civil',
      subscriberId: 'owner',
      status: 'pending',
      paymentStatus: 'pending',
      quoteAmount: null,
      quoteVersion: 0,
    };
    find.mockResolvedValue(stored);
    save.mockImplementation(async (c) => c);
    eligible.mockResolvedValue(true);
    const matchesRequest = jest.fn().mockReturnValue(true),
      provider = { id: 'professional' };
    const rule = {
      toObject: () => ({
        name: 'Test',
        requestType: 'litigation',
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
    const route = new AutoAssignRequestUseCase(
      new RoutingAssignments(
        {} as never,
        {} as never,
        new AssignProviderUseCase(access),
        {} as never,
        {} as never,
      ),
      rules as never,
      data as never,
    );
    const authority = actor(['admin'], 'assign');
    const admin = {
      ...authority,
      permissions: [...authority.permissions, 'routing:assign'],
    };
    const forged = {
      requestType: RequestType.LITIGATION,
      requestId: 'id',
      subscriberId: 'other',
      category: 'fake',
      urgency: 'urgent',
    } as const;
    await route.execute(admin, forged);
    expect(matchesRequest).toHaveBeenCalledWith(
      expect.objectContaining({
        subscriberId: 'owner',
        category: 'civil',
      }),
    );
    expect(eligible).toHaveBeenCalledWith(provider.id, true);
    expect(audit).toHaveBeenCalledWith(
      'id',
      'local-id',
      'assign',
      expect.objectContaining({ providerId: provider.id }),
    );
    expect(send).toHaveBeenCalledWith(
      'assign',
      expect.objectContaining({
        subscriberId: 'owner',
        assignedProviderId: provider.id,
      }),
    );
    expect(data.assignRequestToProvider).not.toHaveBeenCalled();
  });
  it('checks both case and document permissions and rejects forged uploaders', async () => {
    const { access, transaction } = setup();
    const docs = new LitigationDocuments(access);
    await expect(
      docs.upload(actor(['subscriber'], 'update'), 'id', {
        uploadedBy: 'other',
      } as never),
    ).rejects.toThrow(ForbiddenException);
    await expect(
      docs.change(actor(['admin'], 'manage'), 'id', 'file', 'delete'),
    ).rejects.toThrow(ForbiddenException);
    await expect(
      docs.change(
        { ...actor(['admin']), permissions: ['documents:verify'] },
        'id',
        'file',
        'verify',
      ),
    ).rejects.toThrow(ForbiddenException);
    expect(transaction).not.toHaveBeenCalled();
  });
  it('uses the actor for quota and the closed case for charge and owner', async () => {
    const validateMembershipForService = jest
      .fn()
      .mockResolvedValue({ isValid: true });
    const quota = new CheckLitigationQuotaUseCase({
      validateMembershipForService,
    } as never);
    await expect(quota.execute(actor(['admin'], 'create'))).rejects.toThrow(
      ForbiddenException,
    );
    await quota.execute(actor(['subscriber'], 'create'));
    expect(validateMembershipForService).toHaveBeenCalledWith(
      'local-id',
      expect.anything(),
    );
    const getMembershipStatus = jest
        .fn()
        .mockResolvedValue({ membershipId: 'm' }),
      markUsageAsBilled = jest.fn();
    const usage = {
      getMembershipStatus,
      getUnbilledUsage: async () => [{ id: 'usage', litigationCaseId: 'case' }],
      markUsageAsBilled,
    };
    const execute = jest.fn().mockResolvedValue({
      subscriberId: 'owner',
      quoteAmount: { amount: 50, currency: 'USD' },
    });
    const close = new CloseLitigationWithUsageTrackingUseCase(
      usage as never,
      { execute } as never,
    );
    await expect(
      close.execute(actor(['admin'], 'manage'), 'case'),
    ).rejects.toThrow(ForbiddenException);
    expect(execute).not.toHaveBeenCalled();
    await close.execute(
      {
        ...actor(['admin']),
        permissions: ['case:manage', 'update:service-usage'],
      },
      'case',
    );
    expect(getMembershipStatus).toHaveBeenCalledWith('owner');
    expect(markUsageAsBilled).toHaveBeenCalledWith('usage', 50, 'USD');
  });
  it('keeps committed results even if notification delivery fails', async () => {
    const warn = jest.spyOn(Logger, 'warn').mockImplementation(() => undefined);
    try {
      const notifyLitigationCaseCreated = jest
        .fn()
        .mockRejectedValue(new Error('unavailable'));
      const service = new LitigationNotifications({
        notifyLitigationCaseCreated,
      } as never);
      await expect(
        service.send('create', {
          subscriberId: 'owner',
          id: 'case',
        } as LitigationCase),
      ).resolves.toBeUndefined();
      expect(warn).toHaveBeenCalled();
    } finally {
      warn.mockRestore();
    }
  });
  it('never converts a partial payment into a partial refund', () => {
    expect(() =>
      PaymentStatusMapper.toPrisma(PaymentStatusEnum.PARTIALLY_PAID),
    ).toThrow();
    expect(PaymentStatusMapper.toDomain('partially_refunded')).toBe(
      PaymentStatusEnum.RECONCILIATION_REQUIRED,
    );
    expect(PaymentStatusMapper.toDomain('failed')).toBe(
      PaymentStatusEnum.FAILED,
    );
  });
});
