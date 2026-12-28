import type { Document } from '../entities/document.entity';
import type { AuthorizationActor as Actor } from '../../../application/auth/authorization-actor';
export type PrivateIdentity = {
  storageProvider: string;
  objectKey: string;
  resourceType: string;
  deliveryMode: string;
  storageVersion: string;
  deliveryState: string;
};
export type StoredFile = {
  id: string;
  fileName: string;
  fileType: string;
  fileSize: number;
  uploadedAt: Date;
  isVerified: boolean;
} & { [K in keyof PrivateIdentity]?: string | null };

export const DOCUMENT_REPOSITORY = Symbol('DocumentRepository');
export type Filters = {
  limit: number;
  offset: number;
  uploadedBy?: string;
  category?: string;
  verificationStatus?: string;
  isVerified?: boolean;
  searchTerm?: string;
};
export type AccessEvent =
  | 'metadata_viewed'
  | 'download_authorized'
  | 'download_failed'
  | 'download_completed'
  | 'download_denied'
  | 'temporary_access_issued';
export interface IDocumentRepository {
  checkServiceUpload(actor: Actor, id: string): Promise<void>;
  create(actor: Actor, file: Document): Promise<void>;
  files(actor: Actor, serviceId?: string, id?: string): Promise<StoredFile[]>;
  list(
    actor: Actor,
    filters: Filters,
    queue?: boolean,
  ): Promise<{ rows: StoredFile[]; total: number }>;
  statistics(actor: Actor): Promise<{
    total: number;
    totalSize: number;
    averageSize: number;
    byVerificationStatus: Record<string, number>;
  }>;
  review(
    actor: Actor,
    id: string,
    verified: boolean,
    serviceId?: string,
  ): Promise<void>;
  issue(
    actor: Actor,
    id: string,
    scope: string,
    expiresAt: Date,
  ): Promise<string>;
  authorize(
    actor: Actor,
    id: string,
    scope: string,
    grant?: string,
  ): Promise<void>;
  audit(actor: Actor, id: string, event: AccessEvent): Promise<void>;
}
