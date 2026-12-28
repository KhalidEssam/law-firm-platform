import { IntegrityError } from '../../private-file';
import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { v2 as cloudinary } from 'cloudinary';
import { randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import { StorageProvider } from '../../../../domain/document/value-objects/document.vo';
import type { PrivateIdentity } from '../../../../domain/document/ports/document.repository';
import type {
  FileUploadInput,
  IStorageProvider,
} from './storage-provider.interface';
@Injectable()
export class CloudinaryStorageService implements IStorageProvider {
  private readonly options: {
    cloud_name?: string;
    api_key?: string;
    api_secret?: string;
    secure: true;
    resource_type: 'raw';
    type: 'authenticated';
  };
  constructor(config: ConfigService) {
    this.options = {
      cloud_name: config.get<string>('CLOUDINARY_CLOUD_NAME'),
      api_key: config.get<string>('CLOUDINARY_API_KEY'),
      api_secret: config.get<string>('CLOUDINARY_API_SECRET'),
      secure: true,
      resource_type: 'raw',
      type: 'authenticated',
    };
  }
  isConfigured() {
    const { cloud_name, api_key, api_secret } = this.options;
    return !!(
      cloud_name &&
      /^[\w-]+$/.test(cloud_name) &&
      api_key &&
      api_secret
    );
  }
  async inspect(key: string, size: number) {
    if (!this.isConfigured()) throw new ServiceUnavailableException();
    const result: unknown = await cloudinary.api.resource(key, {
      ...this.options,
      timeout: 15000,
    });
    const row = result as Record<string, unknown>;
    if (
      row.public_id !== key ||
      row.resource_type !== 'raw' ||
      row.type !== 'authenticated' ||
      row.bytes !== size ||
      !Number.isSafeInteger(row.version)
    )
      throw new ServiceUnavailableException();
    return {
      assetId: typeof row.asset_id === 'string' ? row.asset_id : undefined,
      storageVersion: String(row.version),
    };
  }
  async upload({ buffer, objectKey }: FileUploadInput) {
    if (!this.isConfigured()) throw new ServiceUnavailableException();
    const publicId = objectKey ?? randomUUID();
    try {
      const result = await cloudinary.uploader.upload(
        'data:application/octet-stream;base64,' + buffer.toString('base64'),
        {
          ...this.options,
          public_id: publicId,
          overwrite: false,
          timeout: 30000,
        },
      );
      if (
        result.public_id !== publicId ||
        result.resource_type !== 'raw' ||
        result.type !== 'authenticated' ||
        !Number.isSafeInteger(result.version) ||
        result.bytes !== buffer.length
      )
        throw new ServiceUnavailableException();
      return {
        success: true,
        provider: StorageProvider.CLOUDINARY,
        publicId,
        storageVersion: String(result.version),
        assetId:
          typeof result.asset_id === 'string' ? result.asset_id : undefined,
        resourceType: 'raw',
        deliveryMode: 'authenticated',
      };
    } catch {
      throw new ServiceUnavailableException('Private upload unavailable');
    }
  }
  async openPrivate(file: PrivateIdentity, size: number, signal: AbortSignal) {
    if (!this.isConfigured()) throw new ServiceUnavailableException();
    try {
      const url = new URL(
        cloudinary.url(file.objectKey, {
          ...this.options,
          sign_url: true,
          analytics: false,
          version: file.storageVersion,
        }),
      );
      if (
        url.origin !== 'https://res.cloudinary.com' ||
        !url.pathname.startsWith(
          '/' + this.options.cloud_name + '/raw/authenticated/s--',
        ) ||
        !url.pathname.endsWith(
          '/v' + file.storageVersion + '/' + file.objectKey,
        )
      )
        throw new ServiceUnavailableException();
      const result = await fetch(url, {
        signal,
        redirect: 'error',
        headers: { 'Accept-Encoding': 'identity' },
      });
      const length = result.headers.get('content-length');
      if (
        result.status !== 200 ||
        !result.body ||
        (length !== null && Number(length) !== size)
      ) {
        await result.body?.cancel();
        if (result.status === 200 && length !== null && Number(length) !== size)
          throw new IntegrityError();
        throw new ServiceUnavailableException();
      }
      return Readable.fromWeb(
        result.body as import('node:stream/web').ReadableStream,
      );
    } catch (error) {
      if (error instanceof IntegrityError) throw error;
      throw new ServiceUnavailableException('Private delivery unavailable');
    }
  }
}
