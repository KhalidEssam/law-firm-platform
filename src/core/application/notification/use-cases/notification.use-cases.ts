import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { NotificationListOptions } from '../../../domain/notification/ports';
import {
  NotificationAccessPolicy as Access,
  type Actor,
} from '../notification-access.policy';
import { NotificationStore } from '../notification-store';
import type { InboxQuery } from '../notification.dto';

@Injectable()
export class InboxUseCases {
  constructor(private readonly store: NotificationStore) {}
  async get(actor: Actor, id: string) {
    const owner = Access.owner(actor);
    const item = await this.store.run((tx) => tx.inbox.findById(id, owner));
    if (!item) throw new NotFoundException();
    return item;
  }
  list(actor: Actor, q: InboxQuery, pathUserId?: string) {
    const owner = Access.owner(actor, pathUserId);
    Access.owner(actor, q.userId);
    const options: NotificationListOptions = {
      type: q.type,
      isRead: q.isRead === undefined ? undefined : q.isRead === 'true',
      relatedEntityType: q.relatedEntityType,
      fromDate: q.fromDate ? new Date(q.fromDate) : undefined,
      toDate: q.toDate ? new Date(q.toDate) : undefined,
      limit: q.limit ?? 50,
      offset: q.offset ?? 0,
      orderBy: q.orderBy,
      orderDir: q.orderDir,
    };
    if (options.fromDate && options.toDate && options.fromDate > options.toDate)
      throw new BadRequestException('Invalid date range');
    return this.store.run(async (tx) => ({
      notifications: await tx.inbox.list(owner, options),
      total: await tx.inbox.count(owner, options),
    }));
  }
  unread(actor: Actor, id: string) {
    const owner = Access.owner(actor, id);
    return this.store.run((tx) => tx.inbox.count(owner, { isRead: false }));
  }
  stats(actor: Actor, id: string) {
    const owner = Access.owner(actor, id);
    return this.store.run((tx) => tx.inbox.getUserNotificationStats(owner));
  }
  mark(actor: Actor, id: string, read: boolean) {
    const owner = Access.owner(actor);
    return this.store.run((tx) => tx.inbox.mark(id, owner, read));
  }
  markAll(actor: Actor, id: string) {
    const owner = Access.owner(actor, id);
    return this.store.run((tx) => tx.inbox.markAllAsRead(owner));
  }
  delete(actor: Actor, id: string) {
    const owner = Access.owner(actor);
    return this.store.run((tx) => tx.inbox.delete(id, owner));
  }
  clear(actor: Actor, id: string) {
    const owner = Access.owner(actor, id);
    return this.store.run((tx) => tx.inbox.deleteByUserId(owner));
  }
}
