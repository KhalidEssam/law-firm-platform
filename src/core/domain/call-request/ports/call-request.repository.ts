import type { CallRequest } from '../entities/call-request.entity';
import type { CallStatus } from '../value-objects/call-status.vo';

export type CallScope =
  | { kind: 'staff' }
  | { kind: 'owner' | 'professional' | 'participant'; userId: string };
export interface CallFilter {
  subscriberId?: string;
  providerId?: string;
  status?: CallStatus;
  consultationType?: string;
  scheduledAfter?: Date;
  scheduledBefore?: Date;
  view?: 'scheduled' | 'upcoming' | 'overdue';
  limit?: number;
  offset?: number;
  orderBy?: 'createdAt' | 'scheduledAt' | 'updatedAt';
  orderDirection?: 'asc' | 'desc';
}
export type CallSummary = Pick<
  CallRequest,
  | 'id'
  | 'requestNumber'
  | 'status'
  | 'scheduledAt'
  | 'scheduledDuration'
  | 'createdAt'
>;
export interface CallPage {
  data: CallSummary[];
  total: number;
  limit: number;
  offset: number;
  hasMore: boolean;
}
export interface ICallRequestRepository {
  find(
    id: string,
    scope: CallScope,
    lock: boolean,
  ): Promise<CallRequest | null>;
  eligible(id: string, accepting: boolean, roles?: string[]): Promise<boolean>;
  list(scope: CallScope, filter: CallFilter): Promise<CallPage>;
  minutes(subscriberId: string, start: Date, end: Date): Promise<number>;
  conflicts(
    provider: string,
    at: Date,
    minutes: number,
    except?: string,
  ): Promise<boolean>;
  verifiedRecording(call: CallRequest, url: string): Promise<boolean>;
  create(call: CallRequest): Promise<CallRequest>;
  save(call: CallRequest, previousVersion: Date): Promise<CallRequest>;
  record(
    call: CallRequest,
    userId: string,
    action: string,
    previous?: CallStatus,
    previousProvider?: string | null,
    reason?: string,
  ): Promise<void>;
}
