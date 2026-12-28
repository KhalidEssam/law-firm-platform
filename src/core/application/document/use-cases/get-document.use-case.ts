import { createHash } from 'node:crypto';
import { Readable, Writable } from 'node:stream';
import { IntegrityError } from '../private-file';
import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
  ForbiddenException,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { Response } from 'express';
import { pipeline } from 'node:stream/promises';
import { Transform } from 'node:stream';
import {
  requireActiveActor,
  type AuthorizationActor as Actor,
} from '../../auth/authorization-actor';
import { ConsultationAccessPolicy } from '../../consultation/policies/consultation-access.policy';
import { SupportTicketAccessPolicy } from '../../support-ticket/support-ticket-access.policy';
import { LitigationDocuments } from '../../litigation-case/litigation-documents';
import { OpinionDocuments } from '../../legal-opinion/opinion-documents';
import {
  DOCUMENT_REPOSITORY,
  type IDocumentRepository,
  type StoredFile,
  type HistoryView,
} from '../../../domain/document/ports/document.repository';
import { DocumentStorageService } from '../services/storage/document-storage.service';
import { DocumentAccessPolicy as Policy } from '../document-access.policy';
import { metadata, requirePrivate } from '../private-file';
type Parent = ReturnType<typeof Policy.parent>;
type Query = Record<string, unknown>;
const keys = new Map([
  ['consultation', 'consultationId'],
  ['legal_opinion', 'legalOpinionId'],
  ['litigation_case', 'litigationCaseId'],
  ['support_ticket', 'supportTicketId'],
  ['service_request', 'serviceRequestId'],
]);
function binding(p: Parent) {
  return p ? p.key + '=' + p.id : '';
}
export function exactSize(expected: number) {
  let bytes = 0;
  return new Transform({
    transform(chunk: Buffer, _enc, done) {
      bytes += chunk.length;
      if (bytes > expected)
        return done(new IntegrityError('Invalid document size'));
      done(null, chunk);
    },
    flush(done) {
      done(
        bytes === expected
          ? undefined
          : new IntegrityError('Incomplete document'),
      );
    },
  });
}
@Injectable()
export class GetDocumentUseCase {
  constructor(
    @Inject(DOCUMENT_REPOSITORY)
    private readonly repository: IDocumentRepository,
    private readonly consultations: ConsultationAccessPolicy,
    private readonly opinions: OpinionDocuments,
    private readonly litigation: LitigationDocuments,
    private readonly tickets: SupportTicketAccessPolicy,
    private readonly storage: DocumentStorageService,
  ) {}
  private async files(
    actor: Actor,
    parent: Parent,
    id?: string,
  ): Promise<StoredFile[]> {
    requireActiveActor(actor);
    switch (parent?.key) {
      case 'consultationId':
        return this.consultations.withRecord(actor, parent.id, 'read', (tx) =>
          tx.files(parent.id, id),
        );
      case 'legalOpinionId':
        return this.opinions.list(actor, parent.id, id);
      case 'litigationCaseId':
        return this.litigation.list(actor, parent.id, id);
      case 'supportTicketId':
        return this.tickets.files(actor, parent.id, id);
      case 'serviceRequestId':
        return this.repository.files(actor, parent.id, id);
      default:
        return this.repository.files(actor, undefined, id);
    }
  }
  async getByRequest(actor: Actor, type: string, id: string) {
    const key = keys.get(type);
    if (!key) throw new BadRequestException();
    const rows = await this.files(actor, Policy.parent({ [key]: id }));
    await this.repository.audit(actor, 'parent:' + id, 'metadata_viewed');
    return { data: rows.map(metadata) };
  }
  private async one(actor: Actor, id: string, parent: Parent) {
    const [row] = await this.files(actor, parent, Policy.id(id));
    if (!row || row.id !== id) throw new NotFoundException();
    return row;
  }
  async execute(actor: Actor, id: string, query: Query) {
    const file = await this.one(actor, id, Policy.parent(query));
    await this.repository.audit(actor, id, 'metadata_viewed');
    return metadata(file);
  }
  async history(
    actor: Actor,
    id: string,
    view: HistoryView,
    { offset = '0', limit = '50', ...query }: Query,
  ) {
    Policy.id(id);
    requireActiveActor(actor);
    if (
      typeof offset !== 'string' ||
      !/^(0|[1-9]\d{0,4})$/.test(offset) ||
      typeof limit !== 'string' ||
      !/^([1-9]\d?|100)$/.test(limit)
    )
      throw new BadRequestException();
    const parent = Policy.parent(query);
    if (parent) await this.one(actor, id, parent);
    const result = await this.repository.history(
      actor,
      id,
      view,
      parent,
      Number(offset),
      Number(limit),
    );
    // Recheck visibility after reading so a concurrent reassignment cannot expose data.
    if (parent) await this.one(actor, id, parent);
    return result;
  }
  async getSignedUrl(actor: Actor, id: string, { expiresIn, ...query }: Query) {
    const ttl = Policy.seconds(expiresIn);
    const parent = Policy.parent(query);
    const file = await this.one(actor, id, parent);
    requirePrivate(file);
    if (!this.storage.hasAvailableProvider())
      throw new ServiceUnavailableException();
    const expiresAt = new Date(Date.now() + ttl * 1000);
    const scope = binding(parent);
    const grant = await this.repository.issue(actor, id, scope, expiresAt);
    return {
      signedUrl:
        '/documents/' +
        id +
        '/download?grant=' +
        grant +
        (scope ? '&' + scope : ''),
      expiresAt,
    };
  }
  async download(
    actor: Actor,
    id: string,
    { grant, preview, ...query }: Query,
    res: Response,
  ) {
    requireActiveActor(actor);
    Policy.id(id);
    if (grant !== undefined) {
      if (typeof grant !== 'string') throw new BadRequestException();
      Policy.id(grant);
    }
    if (preview !== undefined && preview !== 'true' && preview !== 'false')
      throw new BadRequestException();
    const parent = Policy.parent(query);
    const inline = preview === 'true';
    const controller = new AbortController();
    const abort = () => controller.abort();
    const disconnect = () => {
      if (!res.writableFinished) abort();
    };
    res.once('close', disconnect);
    const timer = setTimeout(abort, 30000);

    try {
      const file = await this.one(actor, id, parent);
      requirePrivate(file);
      if (inline && !metadata(file).canPreview) throw new ForbiddenException();
      await this.repository.authorize(actor, id, binding(parent), grant);

      const bytes = Buffer.alloc(file.fileSize);
      try {
        const source = await this.storage.openPrivate(file, controller.signal);
        let position = 0;
        await pipeline(
          source,
          exactSize(file.fileSize),
          new Writable({
            write(chunk: Buffer, _enc, done) {
              position += chunk.copy(bytes, position);
              done();
            },
          }),
          { signal: controller.signal },
        );
        if (createHash('sha256').update(bytes).digest('hex') !== file.checksum)
          throw new IntegrityError();
      } catch (error) {
        if (error instanceof IntegrityError && file.checksum)
          await this.repository.integrityFailure(actor, id, file.checksum);
        throw error;
      }
      requirePrivate(await this.one(actor, id, parent));
      controller.signal.throwIfAborted();
      res.set({
        'Cache-Control': 'private, no-store, max-age=0',
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "default-src 'none'; sandbox",
        'Referrer-Policy': 'no-referrer',
        'Content-Type': inline
          ? 'text/plain; charset=utf-8'
          : 'application/octet-stream',
        'Content-Disposition':
          (inline ? 'inline' : 'attachment') +
          '; filename="document-' +
          id +
          (inline ? '.txt' : '.bin') +
          '"',
        'Content-Length': String(file.fileSize),
      });
      await pipeline(Readable.from([bytes]), res, {
        signal: controller.signal,
      });
    } catch (error) {
      const denied =
        error instanceof NotFoundException ||
        error instanceof ForbiddenException;
      await this.repository.audit(
        actor,
        id,
        denied ? 'download_denied' : 'download_failed',
      );
      if (res.headersSent || res.destroyed) {
        if (!res.destroyed) res.destroy();
        return;
      }
      if (denied) throw error;
      throw new ServiceUnavailableException('Private delivery unavailable');
    } finally {
      clearTimeout(timer);
      res.off('close', disconnect);
    }
    await this.repository.audit(actor, id, 'download_completed');
  }
  getStatistics(actor: Actor, id: string) {
    Policy.self(actor, id);
    return this.repository.statistics(actor);
  }
}
