import {
  Inject,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import {
  CLOUDINARY_PROVIDER,
  type FileUploadInput,
  type IStorageProvider,
} from './storage-provider.interface';
import { StorageProvider } from '../../../../domain/document/value-objects/document.vo';
import type { StoredFile } from '../../../../domain/document/ports/document.repository';
import { requirePrivate } from '../../private-file';
@Injectable()
export class DocumentStorageService {
  constructor(
    @Inject(CLOUDINARY_PROVIDER) private readonly cloud: IStorageProvider,
  ) {}
  hasAvailableProvider() {
    return this.cloud.isConfigured();
  }
  getStatus() {
    return {
      configuredProviders: this.hasAvailableProvider()
        ? [StorageProvider.CLOUDINARY]
        : [],
      s3: { configured: false },
    };
  }
  async upload(file: FileUploadInput) {
    if (!this.hasAvailableProvider()) throw new ServiceUnavailableException();
    return this.cloud.upload(file);
  }
  inspect(key: string, size: number) {
    return this.cloud.inspect(key, size);
  }
  async openPrivate(file: StoredFile, signal: AbortSignal) {
    if (!this.hasAvailableProvider()) throw new ServiceUnavailableException();
    return this.cloud.openPrivate(requirePrivate(file), file.fileSize, signal);
  }
}
