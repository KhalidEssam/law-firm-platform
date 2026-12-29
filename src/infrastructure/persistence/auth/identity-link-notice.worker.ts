import { authIssuer } from '../../../config/auth0';
import { Injectable, Logger, Inject } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { PrismaService } from '../../../prisma/prisma.service';
import { Notification } from '../../../core/domain/notification/entities/notification.entity';
import { EmailNotificationSender } from '../../../core/application/notification/email-notification.sender';
import type { NotificationSender } from '../../../core/application/notification/interfaces/notification-sender.interface';
import { linkAlert } from './prisma-explicit-link';

@Injectable()
export class IdentityLinkNoticeWorker {
  private readonly logger = new Logger(IdentityLinkNoticeWorker.name);
  constructor(
    private readonly prisma: PrismaService,
    @Inject(EmailNotificationSender)
    private readonly sender: NotificationSender,
  ) {}

  @Cron('* * * * *', {
    waitForCompletion: true,
    disabled: process.env.NODE_ENV === 'test',
  })
  async deliver() {
    const due = {
      identity: { issuer: authIssuer() },
      sentAt: null,
      cancelledAt: null,
      attempts: { lt: 8 },
      nextAttemptAt: { lte: new Date() },
    };
    const notices = await this.prisma.identityLinkNotice.findMany({
      where: due,
      orderBy: { nextAttemptAt: 'asc' },
      take: 20,
    });
    for (const { id, identityId, restored, attempts, recipient } of notices) {
      // A short lease prevents multiple workers picking up the same notice.
      const lease = await this.prisma.identityLinkNotice.updateMany({
        where: { ...due, id, attempts },
        data: {
          attempts: { increment: 1 },
          nextAttemptAt: new Date(
            Date.now() + Math.min(5 * 2 ** attempts, 240) * 60000,
          ),
        },
      });
      if (!lease.count) continue;
      const identity = await this.prisma.userIdentity.findFirst({
        where: {
          id: identityId,
          issuer: authIssuer(),
          user: { email: recipient, emailVerified: true, deletedAt: null },
        },
        select: { userId: true, provider: true },
      });
      if (!identity) {
        await this.prisma.identityLinkNotice.update({
          where: { id },
          data: { cancelledAt: new Date() },
        });
        continue;
      }
      const notice = Notification.create({
        userId: identity.userId,
        ...linkAlert(identity.provider, restored),
      });
      try {
        await this.sender.send(notice, recipient);
      } catch {
        this.logger.warn(
          'Could not send login method notification on attempt ' +
            (attempts + 1),
        );
        continue;
      }
      await this.prisma.identityLinkNotice.update({
        where: { id },
        data: { sentAt: new Date() },
      });
    }
  }
}
