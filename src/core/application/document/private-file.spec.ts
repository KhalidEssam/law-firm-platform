import { ConfigService } from '@nestjs/config';
import { ServiceUnavailableException } from '@nestjs/common';
import { v2 as cloudinary } from 'cloudinary';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { metadata, requirePrivate } from './private-file';
import { DocumentAccessPolicy as Policy } from './document-access.policy';
import {
  CloudinaryStorageService,
  DocumentStorageService,
  S3StorageService,
} from './services/storage';
import { exactSize } from './use-cases/get-document.use-case';

const file = {
  id: 'fixture',
  fileName: 'demo.txt',
  fileSize: 3,
  fileType: 'text/plain',
  uploadedAt: new Date(),
  isVerified: false,
  storageProvider: 'cloudinary',
  resourceType: 'raw',
  objectKey: 'private/abc',
  deliveryMode: 'authenticated',
  storageVersion: '123',
  deliveryState: 'private',
  fileUrl: 'https://legacy.invalid/document',
  description: 'private notes',
};
const adapter = () =>
  new CloudinaryStorageService(
    new ConfigService({
      CLOUDINARY_CLOUD_NAME: 'sample',
      CLOUDINARY_API_KEY: 'fixture',
      CLOUDINARY_API_SECRET: 'test-only',
    }),
  );
describe('DOC-02 private delivery', () => {
  afterEach(() => jest.restoreAllMocks());
  it('projects only display metadata and capabilities', () => {
    expect(metadata(file)).toEqual({
      id: file.id,
      fileName: file.fileName,
      fileType: file.fileType,
      fileSize: 3,
      uploadedAt: file.uploadedAt,
      isVerified: false,
      canDownload: true,
      canPreview: true,
    });
    expect(metadata({ ...file, fileType: 'text/html' }).canPreview).toBe(false);
  });
  it.each([
    { deliveryState: 'legacy' },
    { deliveryState: 'blocked' },
    { storageProvider: 'aws_s3' },
    { deliveryMode: 'upload' },
    { resourceType: 'image' },
    { objectKey: '../object' },
    { objectKey: 'https://legacy.invalid' },
    { storageVersion: '0' },
    { fileSize: 0 },
    { fileSize: 26 * 1024 * 1024 },
  ])('blocks untrusted storage metadata %o', (patch) => {
    expect(() => requirePrivate({ ...file, ...patch })).toThrow(
      ServiceUnavailableException,
    );
    expect(metadata({ ...file, ...patch }).canDownload).toBe(false);
  });
  it('defaults to five minutes with integer bounds', () => {
    expect(Policy.seconds(undefined)).toBe(300);
    for (const ttl of ['30', '300', '600'])
      expect(Policy.seconds(ttl)).toBe(Number(ttl));
    for (const ttl of [
      -1,
      '00',
      '-1',
      '1',
      '29',
      '601',
      '300x',
      '30.5',
      ['60'],
      null,
    ])
      expect(() => Policy.seconds(ttl)).toThrow();
  });
  it('never switches to S3 or a legacy URL when credentials are missing', async () => {
    expect(new S3StorageService().isConfigured()).toBe(false);
    const storage = new DocumentStorageService(
      new CloudinaryStorageService(
        new ConfigService({ CLOUDINARY_CLOUD_NAME: '' }),
      ),
    );
    await expect(
      storage.openPrivate(file, new AbortController().signal),
    ).rejects.toThrow(ServiceUnavailableException);
  });
  it('requests authenticated raw uploads and rejects a public provider response', async () => {
    const upload = jest.spyOn(cloudinary.uploader, 'upload').mockResolvedValue({
      type: 'upload',
      bytes: 3,
      version: 1,
      resource_type: 'raw',
      public_id: 'bad',
    } as import('cloudinary').UploadApiResponse);
    await expect(
      adapter().upload({
        buffer: Buffer.from('abc'),
        fileName: 'example.txt',
        mimeType: 'text/plain',
      }),
    ).rejects.toThrow(ServiceUnavailableException);
    expect(upload).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({
        type: 'authenticated',
        resource_type: 'raw',
        overwrite: false,
        public_id: expect.any(String),
      }),
    );
  });
  it('signs an authenticated raw path server-side and blocks redirects', async () => {
    const fetcher = jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(new Response('abc'));
    const signal = new AbortController().signal;
    const source = await adapter().openPrivate(file, 3, signal);
    expect(await source.toArray()).toHaveLength(1);
    const [url, options] = fetcher.mock.calls[0];
    expect(url instanceof URL ? url.href : undefined).toMatch(
      /^https:\/\/res\.cloudinary\.com\/sample\/raw\/authenticated\/s--[\w-]+--\/v123\/private\/abc$/,
    );
    expect(options).toMatchObject({ signal, redirect: 'error' });
  });
  it.each([302, 403, 500, 200])(
    'rejects upstream errors and mismatched lengths (%s)',
    async (status) => {
      jest
        .spyOn(global, 'fetch')
        .mockResolvedValue(
          new Response('abcd', { status, headers: { 'content-length': '4' } }),
        );
      await expect(
        adapter().openPrivate(file, 3, new AbortController().signal),
      ).rejects.toThrow('Private delivery unavailable');
    },
  );
  it('refuses unsigned SDK output before sending a provider request', async () => {
    jest.spyOn(cloudinary, 'url').mockReturnValue(file.fileUrl);
    const fetcher = jest.spyOn(global, 'fetch').mockRejectedValue(new Error());
    await expect(
      adapter().openPrivate(file, 3, new AbortController().signal),
    ).rejects.toThrow(ServiceUnavailableException);
    expect(fetcher).not.toHaveBeenCalled();
  });
  it.each(['ab', 'abcd'])(
    'stops short and oversized streams',
    async (chunk) => {
      await expect(
        pipeline(
          Readable.from([Buffer.from(chunk)]),
          exactSize(3),
          async (stream) => {
            for await (const data of stream) expect(data).toBeDefined();
          },
        ),
      ).rejects.toThrow();
    },
  );
});
