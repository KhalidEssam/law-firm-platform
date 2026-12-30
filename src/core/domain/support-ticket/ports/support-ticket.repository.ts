import type { ChangeContext } from '../../document/ports/document.repository';
import type { SupportTicket } from '../entities/support-ticket.entity';
import type { TicketCategoryEnum } from '../value-objects/ticket-category.vo';
import type { TicketStatusEnum } from '../value-objects/ticket-status.vo';
import type { PriorityEnum } from '../../billing/value-objects/priority.vo';

export type TicketScope =
  | { kind: 'supervisor' }
  | { kind: 'owner' | 'agent' | 'participant'; userId: string };
export type TicketKey = { id: string } | { ticketNumber: string };
export type TicketQueue =
  | 'open'
  | 'active'
  | 'unassigned'
  | 'high-priority'
  | 'overdue'
  | 'requiring-attention';
export type TicketPeriod = { from?: Date; to?: Date };
export interface TicketFilter extends TicketPeriod {
  limit?: number;
  offset?: number;
  orderBy?: 'createdAt' | 'updatedAt' | 'priority' | 'resolvedAt';
  orderDir?: 'asc' | 'desc';
  status?: TicketStatusEnum;
  category?: TicketCategoryEnum;
  priority?: PriorityEnum;
  subscriberId?: string;
  assignedTo?: string;
  isUnassigned?: boolean;
  queue?: TicketQueue;
  maxAgeDays?: number;
}
export type TicketStats = {
  totalOpen: number;
  totalInProgress: number;
  totalResolved: number;
  totalClosed: number;
  byCategory: Record<TicketCategoryEnum, number>;
  byPriority: Record<PriorityEnum, number>;
  unassignedCount: number;
  overdueCount: number;
  averageResolutionTimeHours: number | null;
};
export type TicketFile = {
  id: string;
  uploadedBy: string;
  fileName: string;
  fileUrl?: string | null;
  assetId?: string | null;
  checksum?: string | null;
  category?: string | null;
  storageProvider?: string | null;
  objectKey?: string | null;
  resourceType?: string | null;
  deliveryMode?: string | null;
  storageVersion?: string | null;
  deliveryState?: string | null;
  fileType: string;
  fileSize: number;
  description?: string | null;
  uploadedAt: Date;
};
export type TicketAudience = 'evidence' | 'internal' | 'released';
export type TicketSnapshot = { ticket: SupportTicket; version: number };
export type TicketAction =
  | 'create'
  | 'assign'
  | 'reassign'
  | 'start-progress'
  | 'resolve'
  | 'close'
  | 'reopen'
  | 'priority'
  | 'edit'
  | 'delete'
  | 'document-upload'
  | 'document-verify'
  | 'document-delete'
  | 'document-restore';
export interface ISupportTicketRepository {
  ownerSummaries(
    userId: string,
  ): Promise<{ ticketNumber: string; status: string; createdAt: Date }[]>;
  grants(userId: string): Promise<{ role: string; permissions: string[] }[]>;
  find(
    key: TicketKey,
    scope: TicketScope,
    lock: boolean,
  ): Promise<TicketSnapshot | null>;
  list(
    scope: TicketScope,
    filter: TicketFilter,
  ): Promise<{ tickets: SupportTicket[]; total: number }>;
  workload(agentId: string): Promise<{
    assignedTo: string;
    open: number;
    inProgress: number;
    total: number;
  }>;
  statistics(period: TicketPeriod): Promise<TicketStats>;
  create(ticket: SupportTicket): Promise<TicketSnapshot>;
  save(
    previous: TicketSnapshot,
    ticket: SupportTicket,
  ): Promise<TicketSnapshot>;
  record(
    actorId: string,
    action: TicketAction,
    current: TicketSnapshot,
    previous?: SupportTicket,
    documentId?: string,
    lifecycle?: { from: string; to: string; correlationId: string },
  ): Promise<void>;
  files(
    id: string,
    audiences: TicketAudience[],
    fileId?: string,
  ): Promise<(TicketFile & { isVerified: boolean })[]>;
  saveFile(
    id: string,
    audience: TicketAudience,
    file: TicketFile,
  ): Promise<void>;
  changeFile(
    id: string,
    fileId: string,
    action: 'verify' | 'delete' | 'restore',
    context: ChangeContext,
  ): Promise<boolean>;
}
export const SUPPORT_TICKET_UOW = Symbol('SUPPORT_TICKET_UOW');
export interface SupportTicketUnitOfWork {
  transaction<T>(
    work: (tx: ISupportTicketRepository) => Promise<T>,
  ): Promise<T>;
}
