import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { isEmail } from 'class-validator';
import { Notification } from '../../../domain/notification/entities/notification.entity';
import { NotificationChannel as Channel } from '../../../domain/notification/value-objects/notification-channel.enum';
import { NotificationType as Event } from '../../../domain/notification/value-objects/notification-type.enum';
import {
  NotificationAccessPolicy as Access,
  type Actor,
} from '../notification-access.policy';
import {
  NotificationStore,
  type NotificationSession,
} from '../notification-store';
import { NotificationSender } from '../interfaces/notification-sender.interface';
import type { SendDto, SendTemplateDto } from '../notification.dto';
import { published, render } from './message-template.use-cases';
import { isChannelEnabled } from '../../../domain/notification/entities/notification-preference.entity';

interface Content {
  userId: string;
  type: Event;
  title: string;
  titleAr?: string;
  message: string;
  messageAr?: string;
  relatedEntityType?: string;
  relatedEntityId?: string;
}
export interface BusinessEvent extends Content {
  emailRequested?: boolean;
}
interface Delivery extends Content {
  channel?: Channel;
  templateId?: string;
  templateCode?: string;
  templateVersion?: number;
}

function serverFields(dto: SendDto | SendTemplateDto) {
  const { userId, relatedEntityType, relatedEntityId } = dto;
  if (Boolean(relatedEntityId) !== Boolean(relatedEntityType))
    throw new BadRequestException('Incomplete resource reference');
  return { userId, relatedEntityType, relatedEntityId };
}

async function fromTemplate(
  tx: NotificationSession,
  dto: SendTemplateDto,
): Promise<Delivery> {
  const row = await published(tx, dto.templateCode);
  const text = render(row, dto.variables);
  return {
    ...serverFields(dto),
    type: Event.SYSTEM_ANNOUNCEMENT,
    templateId: row.id,
    templateCode: row.code,
    templateVersion: row.version,
    channel: row.channel,
    title: text.subject ?? row.name,
    titleAr: text.subjectAr,
    message: text.body,
    messageAr: text.bodyAr,
  };
}

type Source = 'manual' | 'templated' | 'worker' | 'event';
@Injectable()
export class NotificationDelivery {
  constructor(
    private readonly store: NotificationStore,
    private readonly sender: NotificationSender,
  ) {}
  async run(
    source: Source,
    actorId: string | null,
    build: (tx: NotificationSession) => Promise<Delivery>,
  ) {
    const prepared = await this.store.run(async (tx) => {
      if (source === 'worker') await tx.verifyWorker(actorId!);
      const data = await build(tx);
      const {
        userId,
        type,
        relatedEntityType: kind,
        relatedEntityId: id,
        templateCode,
      } = data;
      const recipient = await tx.recipient(userId);
      if (type === Event.ADMIN_ALERT) await tx.verifyAdmin(userId);
      const ref = kind ? await tx.verifyReference(userId, kind, id) : undefined;
      if (!ref && id)
        throw new BadRequestException('Incomplete resource reference');
      const rows = await tx.preferences.list(userId);
      const accepts = (channel: Channel) =>
        (!data.channel || data.channel === channel) &&
        isChannelEnabled(rows, templateCode ?? type, channel);
      const stored = accepts(Channel.IN_APP);
      const wantsEmail = accepts(Channel.EMAIL);
      const email =
        wantsEmail && recipient.emailVerified && isEmail(recipient.email)
          ? recipient.email
          : undefined;
      const notification = Notification.create({
        ...data,
        type: templateCode ?? type,
        relatedEntityType: ref?.kind,
        relatedEntityId: ref?.id,
      });
      if (stored) await tx.inbox.create(notification);
      await tx.audit(actorId, 'notification.' + source, notification.id, {
        recipientId: userId,
        stored,
        emailRequested: Boolean(email),
        ...(data.templateId
          ? { templateId: data.templateId, version: data.templateVersion! }
          : {}),
      });
      return { notification, stored, email, wantsEmail };
    });
    // Never invoke an external transport inside the database transaction.
    const { notification, stored, email, wantsEmail } = prepared;
    let outcome = wantsEmail ? 'unavailable' : 'suppressed';
    if (email) {
      try {
        await this.sender.send(notification, email);
        outcome = 'accepted';
      } catch {
        outcome = 'failed';
        Logger.warn(
          'Notification email transport failed',
          NotificationDelivery.name,
        );
      }
    }
    return { notification, stored, email: outcome };
  }
}

@Injectable()
export class ManualDispatch {
  constructor(private readonly delivery: NotificationDelivery) {}
  send(actor: Actor, dto: SendDto) {
    Access.require(actor, 'notification:send');
    const { title, titleAr, message, messageAr } = dto;
    return this.delivery.run('manual', actor.userId, async () => ({
      ...serverFields(dto),
      type: Event.SYSTEM_ANNOUNCEMENT,
      title,
      titleAr,
      message,
      messageAr,
    }));
  }
  templated(actor: Actor, dto: SendTemplateDto) {
    Access.require(actor, 'notification:send-templated');
    return this.delivery.run('templated', actor.userId, (tx) =>
      fromTemplate(tx, dto),
    );
  }
}
@Injectable()
export class NotificationWorker {
  constructor(private readonly delivery: NotificationDelivery) {}
  dispatch(actor: Actor, dto: SendTemplateDto) {
    Access.require(actor, 'notification:dispatch');
    return this.delivery.run('worker', actor.userId, (tx) =>
      fromTemplate(tx, dto),
    );
  }
}

// Private module dependency for named business events. No user-controlled dispatch endpoint.
@Injectable()
export class BusinessNotifications {
  constructor(private readonly delivery: NotificationDelivery) {}
  async execute(event: BusinessEvent) {
    const result = await this.delivery.run('event', null, async () => ({
      ...event,
      channel: event.emailRequested ? undefined : Channel.IN_APP,
    }));
    return result.stored || result.email === 'accepted'
      ? result.notification
      : null;
  }
}
