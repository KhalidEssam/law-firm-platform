import type { Prisma } from '@prisma/client';
import type {
  INotificationPreferenceRepository,
  Setting,
} from '../../../core/domain/notification/ports';
import {
  NotificationChannel as Channel,
  NotificationChannelMapper,
} from '../../../core/domain/notification/value-objects/notification-channel.enum';

export class PrismaNotificationPreferenceRepository
  implements INotificationPreferenceRepository
{
  constructor(private readonly db: Prisma.TransactionClient) {}
  async list(userId: string, channel?: Channel) {
    const rows = await this.db.notificationPreference.findMany({
      where: { userId, channel },
      select: { id: true, eventType: true, channel: true, enabled: true },
      orderBy: [{ channel: 'asc' }, { eventType: 'asc' }],
    });
    return rows.map((row) => ({
      ...row,
      channel: NotificationChannelMapper.toDomain(row.channel),
    }));
  }
  async set(userId: string, changes: Setting[]) {
    const result: Array<Setting & { id: string }> = [];
    for (const { channel, eventType, enabled } of changes) {
      const key = { userId, channel, eventType };
      const { id } = await this.db.notificationPreference.upsert({
        where: { userId_channel_eventType: key },
        create: { ...key, enabled },
        update: { enabled },
        select: { id: true },
      });
      result.push({ id, channel, eventType, enabled });
    }
    return result;
  }
  async setChannel(userId: string, channel: Channel, enabled: boolean) {
    await this.db.notificationPreference.updateMany({
      where: { userId, channel },
      data: { enabled },
    });
    // Cover events with no row, including future template codes.
    await this.set(userId, [{ channel, eventType: '*', enabled }]);
  }
  async clear(userId: string) {
    return (
      await this.db.notificationPreference.deleteMany({ where: { userId } })
    ).count;
  }
}
