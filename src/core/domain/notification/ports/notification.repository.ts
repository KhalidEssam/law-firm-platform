import type { Notification } from '../entities/notification.entity';
export interface NotificationListOptions {
  type?: string;
  isRead?: boolean;
  relatedEntityType?: string;
  fromDate?: Date;
  toDate?: Date;
  limit?: number;
  offset?: number;
  orderBy?: 'createdAt' | 'readAt';
  orderDir?: 'asc' | 'desc';
}
export interface INotificationRepository {
  create(n: Notification): Promise<void>;
  findById(id: string, userId: string): Promise<Notification | null>;
  list(userId: string, query: NotificationListOptions): Promise<Notification[]>;
  count(userId: string, query: NotificationListOptions): Promise<number>;
  mark(id: string, userId: string, read: boolean): Promise<Notification>;
  markAllAsRead(userId: string): Promise<number>;
  delete(id: string, userId: string): Promise<void>;
  deleteByUserId(userId: string): Promise<number>;
  getUserNotificationStats(
    userId: string,
  ): Promise<{ total: number; unread: number; byType: Record<string, number> }>;
}
