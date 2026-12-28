import { Module } from '@nestjs/common';
import { PrismaModule } from '../../prisma/prisma.module';
import {
  NotificationController,
  NotificationTemplateController,
  NotificationPreferenceController,
  NotificationDispatchController,
} from '../http/notification.controller';
import { NotificationIntegrationService } from '../../core/application/notification/notification-integration.service';
import { NotificationStore } from '../../core/application/notification/notification-store';
import { PrismaNotificationStore } from '../../infrastructure/persistence/notification/prisma-notification-store';
import {
  NotificationSender,
  EmailNotificationSender,
  PreferenceUseCases,
  InboxUseCases,
  TemplateUseCases,
  NotificationDelivery,
  ManualDispatch,
  NotificationWorker,
  BusinessNotifications,
} from '../../core/application/notification';

@Module({
  imports: [PrismaModule],
  // Register the literal template collection before the generic inbox ID.
  controllers: [
    NotificationTemplateController,
    NotificationDispatchController,
    NotificationPreferenceController,
    NotificationController,
  ],
  providers: [
    { provide: NotificationStore, useClass: PrismaNotificationStore },
    { provide: NotificationSender, useClass: EmailNotificationSender },
    PreferenceUseCases,
    InboxUseCases,
    TemplateUseCases,
    NotificationDelivery,
    ManualDispatch,
    NotificationWorker,
    BusinessNotifications,
    NotificationIntegrationService,
  ],
  exports: [NotificationIntegrationService, NotificationWorker],
})
export class NotificationModule {}
