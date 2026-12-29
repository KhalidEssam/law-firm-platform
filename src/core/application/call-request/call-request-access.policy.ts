import { Role, Permission } from '../../../authorization/catalog';
import { afterCommit } from '../after-commit';
import {
  overview,
  participant,
  type ProviderAvailabilityDto,
} from './dto/call-response';
import {
  Inject,
  Injectable,
  ForbiddenException,
  NotFoundException,
  ConflictException,
  BadRequestException,
} from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { isUUID, validateSync } from 'class-validator';
import {
  type AuthorizationActor as Actor,
  hasPermission,
  requireActiveActor,
  requirePermission,
} from '../auth/authorization-actor';
import { CallRequest } from '../../domain/call-request/entities/call-request.entity';
import { CallStatus } from '../../domain/call-request/value-objects/call-status.vo';
import { CallPlatformType } from '../../domain/call-request/value-objects/call-platform.vo';
import {
  CALL_REQUEST_UNIT_OF_WORK,
  type ICallRequestUnitOfWork,
  type ICallRequestRepository as Tx,
  type CallScope,
} from '../../domain/call-request/ports';
import * as dto from './dto/call-request.dto';
import { CallNotifications } from './call-notifications';

type Change =
  | { action: 'assign' | 'reassign'; target: string; reason?: string }
  | { action: 'schedule'; input: dto.ScheduleCallDto }
  | { action: 'reschedule'; input: dto.RescheduleCallDto }
  | { action: 'link'; input: dto.UpdateCallLinkDto }
  | { action: 'cancel'; input: dto.CancelCallDto }
  | { action: 'start' | 'no-show' }
  | { action: 'end'; input: dto.EndCallDto };
type Action = Change['action'] | 'read';
const owner = ['subscriber'],
  professional = ['provider', 'lawyer'],
  staff = ['admin', 'platform', Role.SYSTEM_ADMIN];
export function requireCallCreator(actor: Actor) {
  requirePermission(actor, owner, Permission.CALL_CREATE);
}
function scope(actor: Actor, action: Action): CallScope {
  requireActiveActor(actor);
  const self = { userId: actor.userId },
    employee: CallScope = { kind: 'staff' };
  const subscriber: CallScope = { ...self, kind: 'owner' },
    provider: CallScope = { ...self, kind: 'professional' };
  switch (action) {
    case 'assign':
    case 'reassign':
      requirePermission(actor, staff, Permission.CALL_ASSIGN);
      return employee;
    case 'cancel':
      if (hasPermission(actor, staff, Permission.CALL_MANAGE)) return employee;
      requirePermission(actor, owner, Permission.CALL_UPDATE);
      return subscriber;
    case 'start':
    case 'end':
    case 'no-show':
      requirePermission(actor, professional, Permission.CALL_CONDUCT);
      return provider;
    case 'read':
    case 'reschedule':
    case 'schedule':
    case 'link': {
      const permission =
        action === 'read' ? Permission.CALL_READ : Permission.CALL_SCHEDULE;
      if (hasPermission(actor, staff, permission)) return employee;
      const own =
        (action === 'read' || action === 'reschedule') &&
        hasPermission(
          actor,
          owner,
          action === 'read' ? Permission.CALL_READ : Permission.CALL_UPDATE,
        );
      const work = hasPermission(actor, professional, permission);
      if (own && work) return { ...self, kind: 'participant' };
      if (own) return subscriber;
      if (work) return provider;
      throw new ForbiddenException();
    }
  }
}
function validate<T extends object>(type: new () => T, value: T) {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new BadRequestException();
  const parsed = plainToInstance(type, value);
  if (
    validateSync(parsed, { whitelist: true, forbidNonWhitelisted: true }).length
  )
    throw new BadRequestException('Invalid call input');
  return parsed;
}
function checkId(id: string) {
  if (!isUUID(id)) throw new BadRequestException('Invalid ID');
}
function range(start: string, end: string) {
  const from = new Date(start),
    to = new Date(end);
  if (!(from < to) || to.getTime() - from.getTime() > 366 * 86400000)
    throw new BadRequestException(
      'Choose a positive range of at most 366 days',
    );
  return { from, to };
}
function participantScope(
  actor: Actor,
  id: string,
  kind: 'owner' | 'professional',
): CallScope {
  if (hasPermission(actor, staff, Permission.CALL_READ))
    return { kind: 'staff' };
  requirePermission(
    actor,
    kind === 'owner' ? owner : professional,
    Permission.CALL_READ,
  );
  if (id !== actor.userId) throw new NotFoundException();
  return { kind, userId: actor.userId };
}
function meetingPlatform(value: string, declared?: CallPlatformType) {
  if (!URL.canParse(value))
    throw new BadRequestException('Invalid meeting link');
  const url = new URL(value);
  const host = url.hostname;
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.port ||
    url.pathname === '/'
  )
    throw new BadRequestException('Invalid meeting link');
  const platform =
    host === 'meet.google.com'
      ? CallPlatformType.GOOGLE_MEET
      : host === 'teams.microsoft.com' || host === 'teams.live.com'
        ? CallPlatformType.MICROSOFT_TEAMS
        : host === 'zoom.us' || host.endsWith('.zoom.us')
          ? CallPlatformType.ZOOM
          : undefined;
  if (!platform || (declared && declared !== platform))
    throw new BadRequestException('Unsupported meeting host or platform');
  return platform;
}
@Injectable()
export class CallRequestAccessPolicy {
  constructor(
    @Inject(CALL_REQUEST_UNIT_OF_WORK)
    private readonly uow: ICallRequestUnitOfWork,
    private readonly notifications: CallNotifications,
  ) {}
  async create(actor: Actor, value: dto.CreateCallRequestDto) {
    requireCallCreator(actor);
    const q = validate(dto.CreateCallRequestDto, value);
    const saved = await this.uow.transaction(async (tx) => {
      const c = await tx.create(
        CallRequest.create({
          subscriberId: actor.userId,
          purpose: q.purpose,
          consultationType: q.consultationType,
          preferredDate: q.preferredDate ? new Date(q.preferredDate) : null,
          preferredTime: q.preferredTime,
        }),
      );
      await tx.record(c, actor.userId, 'create');
      return c;
    });
    await this.notifications.send('create', saved);
    return overview(saved);
  }

  private async withCall<T>(
    actor: Actor,
    id: string,
    action: Action,
    work: (tx: Tx, c: CallRequest) => Promise<T>,
  ) {
    const access = scope(actor, action);
    checkId(id);
    return this.uow.transaction(async (tx) => {
      const c = await tx.find(id, access, action !== 'read');
      if (!c || (access.kind === 'owner' && c.subscriberId !== actor.userId))
        throw new NotFoundException();
      if (
        access.kind === 'professional' ||
        (access.kind === 'participant' && c.subscriberId !== actor.userId)
      ) {
        if (
          c.assignedProviderId !== actor.userId ||
          c.subscriberId === actor.userId ||
          !(await tx.eligible(actor.userId, false, [...actor.roles]))
        )
          throw new NotFoundException();
      }
      return work(tx, c);
    });
  }
  get(actor: Actor, id: string) {
    return this.withCall(actor, id, 'read', async (tx, c) => {
      const owns =
        c.subscriberId === actor.userId &&
        hasPermission(actor, owner, Permission.CALL_READ);
      const serves =
        c.assignedProviderId === actor.userId &&
        c.subscriberId !== actor.userId &&
        hasPermission(actor, professional, Permission.CALL_READ) &&
        (await tx.eligible(actor.userId, false, [...actor.roles]));
      if (!owns && !serves) return overview(c);
      const canJoin =
        c.callLink &&
        c.assignedProviderId &&
        c.subscriberId !== c.assignedProviderId &&
        c.canJoin() &&
        (serves || (await tx.eligible(c.assignedProviderId, false)));
      const recordingAvailable =
        c.isCompleted() &&
        !!c.recordingUrl &&
        hasPermission(
          actor,
          owns ? owner : professional,
          Permission.CALL_RECORDING_READ,
        ) &&
        (await tx.verifiedRecording(c, c.recordingUrl));
      return participant(c, !!canJoin, recordingAvailable);
    });
  }
  routingContext(actor: Actor, id: string) {
    return this.withCall(actor, id, 'assign', (_tx, c) => {
      if (c.status !== CallStatus.PENDING || c.assignedProviderId)
        throw new ConflictException('Already assigned or closed');
      return Promise.resolve({
        subscriberId: c.subscriberId,
        category: c.consultationType ?? undefined,
        urgency: 'normal',
      });
    });
  }
  list(actor: Actor, value: dto.GetCallRequestsQueryDto) {
    requirePermission(actor, staff, Permission.CALL_READ);
    const q = validate(dto.GetCallRequestsQueryDto, value);
    if (q.scheduledAfter && q.scheduledBefore)
      range(q.scheduledAfter, q.scheduledBefore);
    return this.uow.transaction((tx) =>
      tx.list(
        { kind: 'staff' },
        {
          ...q,
          scheduledAfter: q.scheduledAfter
            ? new Date(q.scheduledAfter)
            : undefined,
          scheduledBefore: q.scheduledBefore
            ? new Date(q.scheduledBefore)
            : undefined,
        },
      ),
    );
  }
  async history(
    actor: Actor,
    id: string,
    view: 'subscriber' | 'provider' | 'upcoming',
    value: dto.PageDto,
  ) {
    const ownerView = view === 'subscriber',
      upcoming = view === 'upcoming';
    const access = participantScope(
      actor,
      id,
      ownerView ? 'owner' : 'professional',
    );
    checkId(id);
    const q = validate(dto.PageDto, value);
    return this.uow.transaction(async (tx) => {
      if (
        access.kind === 'professional' &&
        !(await tx.eligible(id, false, [...actor.roles]))
      )
        throw new NotFoundException();
      const { data } = await tx.list(access, {
        limit: q.limit ?? (upcoming ? 10 : 20),
        offset: q.offset,
        ...(ownerView ? { subscriberId: id } : { providerId: id }),
        ...(upcoming
          ? { view: 'upcoming', orderBy: 'scheduledAt', orderDirection: 'asc' }
          : {}),
      });
      return data;
    });
  }
  async scheduled(actor: Actor, value: dto.ScheduledQueryDto) {
    requirePermission(actor, staff, Permission.CALL_READ);
    const q = validate(dto.ScheduledQueryDto, value);
    const { from, to } = range(q.startDate, q.endDate);
    return (
      await this.uow.transaction((tx) =>
        tx.list(
          { kind: 'staff' },
          {
            view: 'scheduled',
            providerId: q.providerId,
            scheduledAfter: from,
            scheduledBefore: to,
            orderBy: 'scheduledAt',
            orderDirection: 'asc',
            limit: q.limit,
            offset: q.offset,
          },
        ),
      )
    ).data;
  }
  async overdue(actor: Actor, value: dto.PageDto) {
    requirePermission(actor, staff, Permission.CALL_READ);
    const q = validate(dto.PageDto, value);
    return (
      await this.uow.transaction((tx) =>
        tx.list(
          { kind: 'staff' },
          {
            view: 'overdue',
            orderBy: 'scheduledAt',
            orderDirection: 'asc',
            limit: q.limit,
            offset: q.offset,
          },
        ),
      )
    ).data;
  }
  async minutes(actor: Actor, id: string, value: dto.DateRangeDto) {
    participantScope(actor, id, 'owner');
    checkId(id);
    const q = validate(dto.DateRangeDto, value);
    const { from, to } = range(q.startDate, q.endDate);
    const totalMinutes = await this.uow.transaction((tx) =>
      tx.minutes(id, from, to),
    );
    return { totalMinutes, billableMinutes: Math.ceil(totalMinutes / 15) * 15 };
  }
  async availability(
    actor: Actor,
    id: string,
    value: dto.AvailabilityDto,
  ): Promise<ProviderAvailabilityDto> {
    const access = participantScope(actor, id, 'professional');
    checkId(id);
    const q = validate(dto.AvailabilityDto, value);
    return this.uow.transaction(async (tx) => {
      if (
        !(await tx.eligible(
          id,
          false,
          access.kind === 'staff' ? undefined : [...actor.roles],
        ))
      )
        throw new NotFoundException();
      return {
        isAvailable: !(await tx.conflicts(
          id,
          new Date(q.scheduledAt),
          q.durationMinutes,
        )),
      };
    });
  }

  async change(actor: Actor, id: string, m: Change) {
    const { saved, oldScheduledAt } = await this.withCall(
      actor,
      id,
      m.action,
      async (tx, c) => {
        const previous = c.status,
          provider = c.assignedProviderId,
          version = c.updatedAt,
          oldScheduledAt = c.scheduledAt;
        if (provider === c.subscriberId && m.action !== 'reassign')
          throw new ConflictException('Review conflicting participants');
        if (
          ['schedule', 'reschedule', 'link'].includes(m.action) &&
          (!provider || !(await tx.eligible(provider, false)))
        )
          throw new ConflictException('An eligible assignee is required');
        let reason: string | undefined;
        switch (m.action) {
          case 'assign':
          case 'reassign':
            checkId(m.target);
            if (
              m.target === c.subscriberId ||
              !(await tx.eligible(m.target, true))
            )
              throw new BadRequestException('Ineligible professional');
            reason = m.reason;
            transition(() =>
              m.action === 'assign'
                ? c.assignProvider(m.target)
                : c.reassignProvider(m.target),
            );
            break;
          case 'schedule':
          case 'reschedule': {
            const input =
              m.action === 'schedule'
                ? validate(dto.ScheduleCallDto, m.input)
                : validate(dto.RescheduleCallDto, m.input);
            const at = new Date(input.scheduledAt),
              duration = input.durationMinutes ?? c.scheduledDuration;
            if (!provider || !duration) throw new ConflictException();
            if (await tx.conflicts(provider, at, duration, id))
              throw new ConflictException('Slot unavailable');
            if (m.action === 'schedule') {
              const { callLink, platform } = m.input;
              const selected = callLink
                ? meetingPlatform(callLink, platform)
                : platform;
              transition(() =>
                c.schedule({
                  scheduledAt: at,
                  durationMinutes: duration,
                  platform: selected,
                  callLink,
                }),
              );
            } else {
              reason = m.input.reason;
              transition(() =>
                c.reschedule({
                  scheduledAt: at,
                  durationMinutes: duration,
                  reason,
                }),
              );
            }
            break;
          }
          case 'link': {
            const q = validate(dto.UpdateCallLinkDto, m.input);
            const platform = meetingPlatform(q.callLink, q.platform);
            transition(() => c.updateCallLink(q.callLink, platform));
            break;
          }
          case 'cancel':
            reason = validate(dto.CancelCallDto, m.input).reason;
            transition(() => c.cancel(reason));
            break;
          case 'end': {
            const { recordingUrl } = validate(dto.EndCallDto, m.input);
            if (recordingUrl) {
              requirePermission(
                actor,
                professional,
                Permission.CALL_RECORDING_WRITE,
              );
              if (!(await tx.verifiedRecording(c, recordingUrl)))
                throw new ConflictException('Verified recording required');
            }
            transition(() => c.endCall(recordingUrl));
            break;
          }
          case 'start':
            transition(() => c.startCall());
            break;
          case 'no-show':
            transition(() => c.markNoShow());
            break;
        }
        const saved = await tx.save(c, version);
        await tx.record(
          saved,
          actor.userId,
          m.action,
          previous,
          provider,
          reason,
        );
        return { saved, oldScheduledAt };
      },
    );
    await afterCommit(() =>
      this.notifications.send(m.action, saved, oldScheduledAt, actor.userId),
    );
    return overview(saved);
  }
}
function transition(apply: () => void) {
  try {
    apply();
  } catch (error) {
    if (error instanceof Error) throw new ConflictException(error.message);
    throw error;
  }
}
