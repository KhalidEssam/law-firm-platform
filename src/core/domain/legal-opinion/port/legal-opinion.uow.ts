import type { ChangeContext } from '../../document/ports/document.repository';
import type { LegalOpinionRequest } from '../entities/legal-opinion-request.entity';
import type {
  OpinionStatistics,
  PaginatedResult,
} from './legal-opinion-request.repository.interface';

export const LEGAL_OPINION_UNIT_OF_WORK = Symbol('ILegalOpinionUnitOfWork');
export type OpinionScope =
  | { kind: 'admin' }
  | {
      kind: 'client' | 'professional' | 'participant';
      userId: string;
      roles: string[];
    };
export interface OpinionQuery {
  clientId?: string;
  assignedLawyerId?: string;
  status?: string | string[];
  opinionType?: string | string[];
  priority?: string | string[];
  searchTerm?: string;
  isPaid?: boolean;
  isOverdue?: boolean;
  page?: number;
  limit?: number;
  sortBy?: string;
  sortOrder?: 'asc' | 'desc';
}
export type Audience = 'internal' | 'evidence' | 'delivered';
export interface OpinionFile {
  id: string;
  uploadedBy: string;
  fileName: string;
  fileType: string;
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
  fileSize: number;
  description?: string | null;
  uploadedAt: Date;
  isVerified: boolean;
}
export interface OpinionTransaction {
  find(
    id: string,
    scope: OpinionScope,
    lock: boolean,
  ): Promise<LegalOpinionRequest | null>;
  eligible(id: string, accepting: boolean, roles?: string[]): Promise<boolean>;
  list(
    scope: OpinionScope,
    query: OpinionQuery,
  ): Promise<PaginatedResult<LegalOpinionRequest>>;
  statistics(query: OpinionQuery): Promise<OpinionStatistics>;
  save(opinion: LegalOpinionRequest, create: boolean): Promise<void>;
  remove(id: string): Promise<void>;
  settlementMatches(
    opinion: LegalOpinionRequest,
    reference: string,
  ): Promise<boolean>;
  history(
    id: string,
    userId: string,
    from: string | undefined,
    to: string,
    reason?: string,
  ): Promise<void>;
  audit(
    id: string,
    userId: string,
    action: string,
    details?: Record<string, string | null>,
  ): Promise<void>;
  files(
    id: string,
    audiences: Audience[],
    fileId?: string,
  ): Promise<OpinionFile[]>;
  saveFile(id: string, audience: Audience, file: OpinionFile): Promise<void>;
  changeFile(
    id: string,
    fileId: string,
    action: 'verify' | 'delete' | 'restore',
    context: ChangeContext,
  ): Promise<boolean>;
}
export interface ILegalOpinionUnitOfWork {
  transaction<T>(work: (tx: OpinionTransaction) => Promise<T>): Promise<T>;
}
