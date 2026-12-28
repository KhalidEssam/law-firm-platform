import type {
  INotificationRepository,
  IMessageTemplateRepository,
  INotificationPreferenceRepository,
} from '../../domain/notification/ports';

export interface Reference {
  kind: string;
  id: string;
}
export interface NotificationSession {
  inbox: INotificationRepository;
  templates: IMessageTemplateRepository;
  preferences: INotificationPreferenceRepository;
  recipient(userId: string): Promise<{ email: string; emailVerified: boolean }>;
  verifyReference(
    userId: string,
    kind: string,
    id?: string,
  ): Promise<Reference>;
  verifyAdmin(id: string): Promise<void>;
  verifyWorker(id: string): Promise<void>;
  audit(
    userId: string | null,
    action: string,
    entityId: string,
    details: Record<string, string | number | boolean>,
  ): Promise<void>;
}

export abstract class NotificationStore {
  abstract run<T>(work: (tx: NotificationSession) => Promise<T>): Promise<T>;
}
