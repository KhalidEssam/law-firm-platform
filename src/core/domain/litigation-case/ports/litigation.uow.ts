import type { ChangeContext } from '../../document/ports/document.repository';
import type {
  LitigationCase,
  LitigationSettlement,
  LitigationAudience,
} from '@prisma/client';
import type {
  LitigationQuery,
  PaginatedResult,
  LitigationCaseStatistics,
} from '../port/litigation-case.repository';
export const LITIGATION_UNIT_OF_WORK = Symbol('ILitigationUnitOfWork');
export type LitigationScope =
  | { kind: 'staff' }
  | {
      kind: 'owner' | 'professional' | 'participant';
      userId: string;
      roles: string[];
    };
export type CaseSummary = Pick<
  LitigationCase,
  | 'id'
  | 'subscriberId'
  | 'assignedProviderId'
  | 'caseNumber'
  | 'title'
  | 'caseType'
  | 'createdAt'
  | 'submittedAt'
  | 'status'
  | 'paymentStatus'
>;
export type NewCase = Pick<
  LitigationCase,
  | 'subscriberId'
  | 'caseNumber'
  | 'title'
  | 'description'
  | 'caseType'
  | 'caseSubtype'
  | 'courtName'
  | 'caseDetails'
>;
export interface CaseFile {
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

export interface LitigationTransaction {
  find(
    id: string,
    scope: LitigationScope,
    lock: boolean,
  ): Promise<LitigationCase | null>;
  eligible(id: string, accepting: boolean, roles?: string[]): Promise<boolean>;
  list(
    scope: LitigationScope,
    query: LitigationQuery,
  ): Promise<PaginatedResult<CaseSummary>>;
  statistics(query: LitigationQuery): Promise<LitigationCaseStatistics>;
  create(input: NewCase): Promise<LitigationCase>;
  save(record: LitigationCase): Promise<LitigationCase>;
  settlement(id: string): Promise<LitigationSettlement | null>;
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
    audiences: LitigationAudience[],
    fileId?: string,
  ): Promise<CaseFile[]>;
  saveFile(
    id: string,
    audience: LitigationAudience,
    file: CaseFile,
  ): Promise<void>;
  changeFile(
    id: string,
    fileId: string,
    action: 'verify' | 'delete' | 'restore',
    context: ChangeContext,
  ): Promise<boolean>;
}
export interface ILitigationUnitOfWork {
  transaction<T>(work: (tx: LitigationTransaction) => Promise<T>): Promise<T>;
}
