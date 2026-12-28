import type { Readable } from 'node:stream';
import type { UploadResult } from '../../../../domain/document/value-objects/document.vo';
import type { PrivateIdentity } from '../../../../domain/document/ports/document.repository';
export interface FileUploadInput {
  buffer: Buffer;
  objectKey?: string;
  fileName: string;
  mimeType: string;
}
export interface IStorageProvider {
  isConfigured(): boolean;
  inspect(
    key: string,
    size: number,
  ): Promise<{ assetId?: string; storageVersion: string }>;
  upload(input: FileUploadInput): Promise<UploadResult>;
  openPrivate(
    file: PrivateIdentity,
    size: number,
    signal: AbortSignal,
  ): Promise<Readable>;
}
export const CLOUDINARY_PROVIDER = Symbol('CLOUDINARY_PROVIDER');
export const S3_PROVIDER = Symbol('S3_PROVIDER');
