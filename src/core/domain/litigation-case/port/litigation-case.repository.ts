import type { CaseStatusEnum } from '../value-objects/litigation-case.vo';
export interface LitigationQuery {
  subscriberId?: string;
  assignedProviderId?: string;
  caseType?: string;
  status?: CaseStatusEnum | CaseStatusEnum[];
  paymentStatus?:
    | 'pending'
    | 'paid'
    | 'failed'
    | 'refunded'
    | 'reconciliation_required';
  searchTerm?: string;
  submittedFrom?: string;
  submittedTo?: string;
  closedFrom?: string;
  closedTo?: string;
  page?: number;
  limit?: number;
  sortBy?: string;
  sortOrder?: 'asc' | 'desc';
}
export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  hasNext: boolean;
  hasPrevious: boolean;
}

export interface PaginatedResult<T> {
  data: T[];
  pagination: PaginationMeta;
}

export interface LitigationCaseStatistics {
  total: number;
  byStatus: Record<string, number>;
  byType: Record<string, number>;
  byPaymentStatus: Record<string, number>;
  revenueByCurrency: Record<string, number | null>;
  revenueMinorByCurrency: Record<string, string>;
  totalRevenue: number | null;
  averageRevenue: number | null;
  activeCount: number;
  closedCount: number;
}
