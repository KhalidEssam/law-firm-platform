import { ServiceUnavailableException } from '@nestjs/common';
import {
  DEFAULT_MAX_FILE_SIZE,
  StorageProvider,
} from '../../domain/document/value-objects/document.vo';

import type {
  StoredFile,
  PrivateIdentity,
} from '../../domain/document/ports/document.repository';
export class IntegrityError extends Error {}
export function identity(file: Partial<StoredFile>): PrivateIdentity | null {
  const {
    storageProvider,
    objectKey,
    resourceType,
    deliveryMode,
    storageVersion,
    deliveryState,
  } = file;
  if (
    !file.checksum ||
    !/^[0-9a-f]{64}$/.test(file.checksum) ||
    storageProvider !== String(StorageProvider.CLOUDINARY) ||
    deliveryState !== 'private' ||
    deliveryMode !== 'authenticated' ||
    resourceType !== 'raw' ||
    !storageVersion ||
    !/^[1-9]\d{0,19}$/.test(storageVersion) ||
    !objectKey ||
    objectKey.length > 512 ||
    !/^(?:[\w-]+\/)*[\w-]+(?:\.[A-Za-z0-9]+)?$/.test(objectKey)
  )
    return null;
  return {
    storageProvider,
    objectKey,
    resourceType,
    deliveryMode,
    storageVersion,
    deliveryState,
  };
}
export function requirePrivate(file: Partial<StoredFile>) {
  const result = identity(file);
  if (
    !result ||
    !file.fileSize ||
    file.fileSize < 1 ||
    file.fileSize > DEFAULT_MAX_FILE_SIZE
  )
    throw new ServiceUnavailableException('Private delivery unavailable');
  return result;
}
export function metadata(file: StoredFile) {
  const { id, fileName, fileType, fileSize, isVerified, uploadedAt } = file;
  const canDownload =
    !!identity(file) && fileSize > 0 && fileSize <= DEFAULT_MAX_FILE_SIZE;
  return {
    id,
    fileName,
    fileType,
    fileSize,
    isVerified,
    uploadedAt,
    canDownload,
    canPreview: canDownload && fileType === 'text/plain',
  };
}
