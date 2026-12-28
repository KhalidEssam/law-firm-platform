import { RequestType } from '../../domain/routing/value-objects/request-type.vo';
import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
  Logger,
} from '@nestjs/common';
import type { AuthorizationActor } from '../auth/authorization-actor';
import { CallRequestAccessPolicy } from './call-request-access.policy';
import { CallRequest } from '../../domain/call-request/entities/call-request.entity';
import { CallStatus } from '../../domain/call-request/value-objects/call-status.vo';
import type { ICallRequestRepository } from '../../domain/call-request/ports';
import {
  AssignProviderUseCase,
  EndCallUseCase,
} from './use-cases/call-request.use-cases';
import {
  RoutingAssignments,
  AutoAssignRequestUseCase,
} from '../routing/use-cases/auto-assign.use-cases';
import {
  CheckCallQuotaUseCase,
  CreateCallRequestWithMembershipUseCase,
  EndCallWithUsageTrackingUseCase,
} from './use-cases/membership';
import { CreateCallRequestWithRoutingUseCase } from './use-cases/routing';
import { CallNotifications } from './call-notifications';

const id = randomUUID(),
  owner = randomUUID(),
  professional = randomUUID();
const request = {
  purpose: 'Confidential legal advice',
  consultationType: 'civil',
};
function actor(
  userId: string,
  roles: string[],
  ...permissions: string[]
): AuthorizationActor {
  return {
    userId,
    status: 'active',
    roles,
    permissions: permissions.map((p) => 'call:' + p),
  };
}
function setup() {
  const find = jest.fn().mockResolvedValue(null),
    save = jest.fn(async (c) => c),
    eligible = jest.fn().mockResolvedValue(true),
    send = jest.fn(),
    record = jest.fn(),
    verifiedRecording = jest.fn();
  const tx = {
    find,
    save,
    eligible,
    record,
    verifiedRecording,
  } as unknown as ICallRequestRepository;
  const transaction = jest.fn(async (work) => work(tx));
  const policy = new CallRequestAccessPolicy({ transaction }, {
    send,
  } as never);
  return {
    policy,
    transaction,
    find,
    save,
    eligible,
    send,
    record,
    verifiedRecording,
  };
}
describe('Call request authority', () => {
  it('rejects missing, inactive and unprivileged actors before reading calls', async () => {
    const { policy, transaction } = setup();
    for (const a of [
      undefined as never,
      actor('', ['subscriber'], 'read'),
      actor(owner, ['user'], 'read'),
      actor(owner, ['admin']),
      actor(owner, ['partner'], 'read'),
      { ...actor(owner, ['provider'], 'read'), status: 'pending' as const },
    ]) {
      await expect(policy.get(a, id)).rejects.toThrow(ForbiddenException);
    }
    expect(transaction).not.toHaveBeenCalled();
  });
  it('does not let a subscriber pick a different owner or inject privileged fields', async () => {
    const { policy, transaction } = setup();
    const user = actor(owner, ['subscriber'], 'create');
    for (const fields of [
      { subscriberId: professional },
      { recordingUrl: 'https://example.test/file' },
      { status: 'completed' },
    ]) {
      await expect(
        policy.create(user, { ...request, ...fields }),
      ).rejects.toThrow(BadRequestException);
    }
    expect(transaction).not.toHaveBeenCalled();
  });
  it('requires own-account authority on subscriber usage and professional history', async () => {
    const { policy, transaction } = setup();
    await expect(
      policy.minutes(
        actor(owner, ['subscriber'], 'read'),
        professional,
        {} as never,
      ),
    ).rejects.toThrow(NotFoundException);
    await expect(
      policy.history(
        actor(professional, ['provider'], 'read'),
        owner,
        'upcoming',
        {},
      ),
    ).rejects.toThrow(NotFoundException);
    await expect(
      policy.availability(
        actor(professional, ['provider'], 'read'),
        owner,
        {} as never,
      ),
    ).rejects.toThrow(NotFoundException);
    expect(transaction).not.toHaveBeenCalled();
  });
  it('uses operation-specific scopes for an actor holding subscriber and professional roles', async () => {
    const { policy, find, send } = setup();
    const mixed = actor(
      owner,
      ['subscriber', 'provider'],
      'read',
      'update',
      'conduct',
      'schedule',
    );
    await expect(policy.get(mixed, id)).rejects.toThrow(NotFoundException);
    expect(find).toHaveBeenLastCalledWith(
      id,
      { kind: 'participant', userId: owner },
      false,
    );
    await expect(
      policy.change(mixed, id, { action: 'cancel', input: {} }),
    ).rejects.toThrow(NotFoundException);
    expect(find).toHaveBeenLastCalledWith(
      id,
      { kind: 'owner', userId: owner },
      true,
    );
    await expect(policy.change(mixed, id, { action: 'start' })).rejects.toThrow(
      NotFoundException,
    );
    expect(find).toHaveBeenLastCalledWith(
      id,
      { kind: 'professional', userId: owner },
      true,
    );
    expect(send).not.toHaveBeenCalled();
  });
  it('keeps session control with the assigned professional even when staff have a conduct grant', async () => {
    const { policy, find, record, save } = setup();
    await expect(
      policy.change(actor(owner, ['admin'], 'conduct'), id, {
        action: 'start',
      }),
    ).rejects.toThrow(ForbiddenException);
    find.mockResolvedValue(
      CallRequest.create({
        id,
        subscriberId: owner,
        ...request,
        assignedProviderId: professional,
      }),
    );
    await expect(
      policy.change(actor(randomUUID(), ['lawyer'], 'conduct'), id, {
        action: 'start',
      }),
    ).rejects.toThrow(NotFoundException);
    expect(record).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
  });
  it('checks the recording read grant before consulting recording evidence', async () => {
    const { policy, find, verifiedRecording } = setup();
    find.mockResolvedValue(
      CallRequest.create({
        id,
        subscriberId: owner,
        ...request,
        status: CallStatus.COMPLETED,
        assignedProviderId: professional,
        recordingUrl: 'https://recording.example.test/secret',
      }),
    );
    const info = await policy.get(actor(owner, ['subscriber'], 'read'), id);
    expect(info).toMatchObject({ recordingAvailable: false });
    expect(info).not.toHaveProperty('recordingUrl');
    expect(verifiedRecording).not.toHaveBeenCalled();
  });
  it('binds the join window to the booked time and clears credentials on reassignment', () => {
    const time = new Date(Date.now() + 3600000);
    const c = CallRequest.create({
      id,
      subscriberId: owner,
      ...request,
      assignedProviderId: professional,
      status: CallStatus.SCHEDULED,
      scheduledAt: time,
      scheduledDuration: 30,
      callLink: 'https://meet.google.com/room',
    });
    expect(c.canJoin(new Date(+time - 900001))).toBe(false);
    expect(c.canJoin(new Date(+time - 900000))).toBe(true);
    expect(c.canJoin(new Date(+time + 1800000))).toBe(false);
    c.reassignProvider(randomUUID());
    expect(c.callLink).toBeNull();
    expect(c.scheduledAt).toBeNull();
    expect(c.canJoin(time)).toBe(false);
  });
  it('rejects unauthorized routing before loading rules and ignores caller supplied routing criteria', async () => {
    const { policy, find, eligible, record, send } = setup();
    find.mockResolvedValue(
      CallRequest.create({ id, subscriberId: owner, ...request }),
    );
    const matchesRequest = jest.fn().mockReturnValue(true);
    const selected = { id: professional };
    const rule = {
      toObject: () => ({
        name: 'Test',
        requestType: 'call',
        routingStrategy: 'load_balanced',
        priority: 1,
        conditions: {},
        targetProviders: {},
      }),
      matchesRequest,
      supportsAutoAssignment: () => true,
      getEligibleProviders: () => [selected],
      selectProvider: () => selected,
    };
    const rules = {
      transaction: (work: () => Promise<unknown>) => work(),
      lockRule: async () => null,
      findActiveByRequestType: jest.fn().mockResolvedValue([rule]),
    };
    const data = {
      providers: async () => [selected],
      assignRequestToProvider: jest.fn(),
    };
    const routing = new AutoAssignRequestUseCase(
      new RoutingAssignments(
        {} as never,
        {} as never,
        {} as never,
        new AssignProviderUseCase(policy),
        {} as never,
      ),
      rules as never,
      data as never,
    );
    const input = {
      requestId: id,
      requestType: RequestType.CALL as const,
      subscriberId: professional,
      category: 'other',
      urgency: 'urgent',
    };
    for (const who of [
      undefined,
      actor(owner, ['subscriber'], 'assign'),
      actor(owner, ['admin']),
    ])
      await expect(
        routing.execute(who as AuthorizationActor, input),
      ).rejects.toThrow(ForbiddenException);
    expect(rules.findActiveByRequestType).not.toHaveBeenCalled();
    const authority = actor(randomUUID(), ['admin'], 'assign');
    const admin = {
      ...authority,
      permissions: [...authority.permissions, 'routing:assign'],
    };
    await routing.execute(admin, input);
    expect(matchesRequest).toHaveBeenCalledWith(
      expect.objectContaining({
        subscriberId: owner,
        category: 'civil',
        urgency: 'normal',
      }),
    );
    expect(eligible).toHaveBeenCalledWith(professional, true);
    expect(record).toHaveBeenCalledWith(
      expect.objectContaining({ assignedProviderId: professional }),
      admin.userId,
      'assign',
      CallStatus.PENDING,
      null,
      undefined,
    );
    expect(send).toHaveBeenCalledTimes(1);
    expect(data.assignRequestToProvider).not.toHaveBeenCalled();
  });
  it('uses the subscriber actor for quota checks without delegating staff authority', async () => {
    const validateMembershipForService = jest
      .fn()
      .mockResolvedValue({ isValid: true, membershipId: 'm' });
    const membership = { validateMembershipForService };
    const check = new CheckCallQuotaUseCase(membership as never);
    await expect(
      check.execute(actor(owner, ['user'], 'create')),
    ).rejects.toThrow(ForbiddenException);
    const subscriber = actor(owner, ['subscriber'], 'create');
    await check.execute(subscriber);
    const execute = jest.fn().mockResolvedValue({ subscriberId: owner, id });
    const create = new CreateCallRequestWithMembershipUseCase(
      membership as never,
      { execute } as never,
    );
    const autoAssignCallRequest = jest.fn();
    const route = new CreateCallRequestWithRoutingUseCase(create, {
      autoAssignCallRequest,
    } as never);
    await route.execute(subscriber, request);
    expect(execute).toHaveBeenCalledWith(subscriber, request);
    expect(validateMembershipForService).toHaveBeenCalledWith(
      owner,
      expect.anything(),
    );
    expect(autoAssignCallRequest).not.toHaveBeenCalled();
  });
  it('uses the completed call owner and server duration for usage tracking', async () => {
    const { policy, find } = setup();
    find.mockResolvedValue(
      CallRequest.create({
        id,
        subscriberId: owner,
        ...request,
        status: CallStatus.IN_PROGRESS,
        assignedProviderId: professional,
        callStartedAt: new Date(Date.now() - 17 * 60000),
      }),
    );
    const recordServiceUsage = jest
      .fn()
      .mockResolvedValue({ quotaRemaining: 12 });
    const wrapper = new EndCallWithUsageTrackingUseCase(
      { recordServiceUsage } as never,
      new EndCallUseCase(policy),
    );
    await expect(
      wrapper.execute(actor(owner, ['subscriber'], 'conduct'), id),
    ).rejects.toThrow(ForbiddenException);
    expect(recordServiceUsage).not.toHaveBeenCalled();
    const completed = await wrapper.execute(
      actor(professional, ['lawyer'], 'conduct'),
      id,
    );
    expect(completed.minutesUsed).toBe(17);
    expect(recordServiceUsage).toHaveBeenCalledWith(
      expect.objectContaining({ requestId: id, userId: owner }),
    );
  });
  it('handles sender failure after commit and never puts legal details in messages', async () => {
    const warn = jest.spyOn(Logger, 'warn').mockImplementation(() => undefined);
    try {
      const notifyCallRequestCreated = jest
        .fn()
        .mockRejectedValue(new Error('offline'));
      const notifications = new CallNotifications({
        notifyCallRequestCreated,
      } as never);
      await notifications.send(
        'create',
        CallRequest.create({ id, subscriberId: owner, ...request }),
      );
      expect(warn).toHaveBeenCalled();
      expect(JSON.stringify(notifyCallRequestCreated.mock.calls)).not.toContain(
        request.purpose,
      );
    } finally {
      warn.mockRestore();
    }
  });
});
