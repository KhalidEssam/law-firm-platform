import type { Prisma, Notification as Row } from '@prisma/client';
import { Notification } from '../../../core/domain/notification/entities/notification.entity';
import type {
  INotificationRepository,
  NotificationListOptions,
} from '../../../core/domain/notification/ports';
import { isValidRequestType } from '../../../core/domain/routing/value-objects/request-type.vo';

function reference(kind?: string) {
  if (!kind) return {};
  return isValidRequestType(kind)
    ? { relatedEntityType: kind }
    : { relatedEntityKind: kind };
}
function toDomain(row: Row) {
  return Notification.rehydrate({
    ...row,
    titleAr: row.titleAr ?? undefined,
    messageAr: row.messageAr ?? undefined,
    relatedEntityType:
      row.relatedEntityType ?? row.relatedEntityKind ?? undefined,
    relatedEntityId: row.relatedEntityId ?? undefined,
    readAt: row.readAt ?? undefined,
  });
}
function filter(
  userId: string,
  q: NotificationListOptions,
): Prisma.NotificationWhereInput {
  return {
    userId,
    type: q.type,
    isRead: q.isRead,
    ...reference(q.relatedEntityType),
    createdAt: { gte: q.fromDate, lte: q.toDate },
  };
}

export class PrismaNotificationRepository implements INotificationRepository {
  constructor(private readonly db: Prisma.TransactionClient) {}
  async create(n: Notification) {
    await this.db.notification.create({
      data: {
        id: n.id,
        userId: n.userId,
        type: n.type,
        title: n.title,
        titleAr: n.titleAr,
        message: n.message,
        messageAr: n.messageAr,
        createdAt: n.createdAt,
        relatedEntityId: n.relatedEntityId,
        ...reference(n.relatedEntityType),
      },
    });
  }
  async findById(id: string, userId: string) {
    const row = await this.db.notification.findUnique({
      where: { id, userId },
    });
    return row ? toDomain(row) : null;
  }
  async list(userId: string, q: NotificationListOptions) {
    const rows = await this.db.notification.findMany({
      where: filter(userId, q),
      take: q.limit ?? 50,
      skip: q.offset ?? 0,
      orderBy: [
        { [q.orderBy ?? 'createdAt']: q.orderDir ?? 'desc' },
        { id: 'desc' },
      ],
    });
    return rows.map(toDomain);
  }
  count(userId: string, q: NotificationListOptions) {
    return this.db.notification.count({ where: filter(userId, q) });
  }
  async mark(id: string, userId: string, read: boolean) {
    return toDomain(
      await this.db.notification.update({
        where: { id, userId },
        data: { isRead: read, readAt: read ? new Date() : null },
      }),
    );
  }
  async markAllAsRead(userId: string) {
    return (
      await this.db.notification.updateMany({
        where: { userId, isRead: false },
        data: { isRead: true, readAt: new Date() },
      })
    ).count;
  }
  async delete(id: string, userId: string) {
    await this.db.notification.delete({ where: { id, userId } });
  }
  async deleteByUserId(userId: string) {
    return (await this.db.notification.deleteMany({ where: { userId } })).count;
  }
  async getUserNotificationStats(userId: string) {
    const groups = await this.db.notification.groupBy({
      where: { userId },
      by: ['type', 'isRead'],
      _count: true,
    });
    const byType: Record<string, number> = Object.create(null);
    let total = 0,
      unread = 0;
    for (const { type, isRead, _count: n } of groups) {
      byType[type] = (byType[type] ?? 0) + n;
      total += n;
      if (!isRead) unread += n;
    }
    return { total, unread, byType };
  }
}
