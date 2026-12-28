import type { NotificationChannel } from '../value-objects/notification-channel.enum';
import type { TemplateVariables } from '../value-objects/template-variable.vo';
export interface TemplateContent {
  code: string;
  name: string;
  channel: NotificationChannel;
  body: string;
  bodyAr: string;
  subject?: string;
  subjectAr?: string;
  variables: ReturnType<TemplateVariables['toJSON']>;
}
export interface TemplateRecord extends Omit<TemplateContent, 'variables'> {
  id: string;
  variables: unknown;
  version: number;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
  publishedAt: Date | null;
}
export interface MessageTemplateListOptions {
  channel?: NotificationChannel;
  isActive?: boolean;
  search?: string;
  limit?: number;
  offset?: number;
  orderBy?: 'code' | 'name' | 'createdAt' | 'updatedAt';
  orderDir?: 'asc' | 'desc';
}
export interface IMessageTemplateRepository {
  find(key: { id: string } | { code: string }): Promise<TemplateRecord>;
  list(
    q: MessageTemplateListOptions,
  ): Promise<{ data: TemplateRecord[]; total: number }>;
  create(data: TemplateContent): Promise<TemplateRecord>;
  change(
    id: string,
    version: number,
    change: TemplateContent | boolean,
  ): Promise<TemplateRecord>;
  delete(id: string, version: number): Promise<void>;
}
