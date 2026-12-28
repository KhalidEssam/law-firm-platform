import type { NotificationChannel as Channel } from '../value-objects/notification-channel.enum';
export interface Setting {
  channel: Channel;
  eventType: string;
  enabled: boolean;
}
export interface SavedSetting extends Setting {
  id: string;
}
export interface INotificationPreferenceRepository {
  list(userId: string, channel?: Channel): Promise<SavedSetting[]>;
  set(userId: string, changes: Setting[]): Promise<SavedSetting[]>;
  setChannel(userId: string, channel: Channel, enabled: boolean): Promise<void>;
  clear(userId: string): Promise<number>;
}
