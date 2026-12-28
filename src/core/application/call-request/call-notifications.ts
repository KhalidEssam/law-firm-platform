import { Injectable, Logger } from '@nestjs/common';
import type { CallRequest } from '../../domain/call-request/entities/call-request.entity';
import { NotificationIntegrationService } from '../notification/notification-integration.service';

@Injectable()
export class CallNotifications {
  constructor(private readonly service: NotificationIntegrationService) {}
  // Run only after commit. Meeting credentials, recording locations and legal details stay out of messages.
  async send(
    action: string,
    c: CallRequest,
    oldScheduledAt?: Date | null,
    actorId?: string,
  ) {
    const {
      id: callRequestId,
      requestNumber,
      subscriberId,
      assignedProviderId: providerId,
      scheduledAt,
      scheduledDuration,
      actualDuration,
    } = c;
    const base = { callRequestId, requestNumber, subscriberId };
    const n = this.service;
    try {
      switch (action) {
        case 'create':
          await n.notifyCallRequestCreated({
            ...base,
            purpose: 'Consultation',
          });
          break;
        case 'assign':
        case 'reassign':
          if (providerId) {
            const payload = { ...base, providerId, purpose: 'Consultation' };
            await Promise.all([
              n.notifyCallRequestAssignedToSubscriber(payload),
              n.notifyCallRequestAssignedToProvider(payload),
            ]);
          }
          break;
        case 'schedule':
          if (providerId && scheduledAt && scheduledDuration)
            await n.notifyCallScheduled({
              ...base,
              providerId,
              scheduledAt,
              durationMinutes: scheduledDuration,
            });
          break;
        case 'reschedule':
          if (providerId && oldScheduledAt && scheduledAt)
            await n.notifyCallRescheduled({
              ...base,
              providerId,
              oldScheduledAt,
              newScheduledAt: scheduledAt,
            });
          break;
        case 'cancel':
          await n.notifyCallCancelled({
            ...base,
            providerId: providerId ?? undefined,
            cancelledBy: actorId === subscriberId ? 'subscriber' : 'system',
          });
          break;
        case 'end':
          await n.notifyCallCompleted({
            ...base,
            durationMinutes: actualDuration ?? 0,
          });
          break;
        case 'no-show':
          if (providerId && scheduledAt)
            await n.notifyCallNoShow({ ...base, providerId, scheduledAt });
          break;
      }
    } catch {
      Logger.warn(
        'Call notification failed after commit',
        CallNotifications.name,
      );
    }
  }
}
