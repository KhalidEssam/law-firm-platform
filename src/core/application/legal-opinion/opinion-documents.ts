import { DocumentAccessPolicy as DocumentPolicy } from '../document/document-access.policy';
import type { ChangeContext } from '../../domain/document/ports/document.repository';
import { documentAudit } from '../document/document-access.policy';
import {
  Injectable,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { LegalOpinionAccessPolicy } from './legal-opinion-access.policy';
import {
  type AuthorizationActor,
  requirePermission,
} from '../auth/authorization-actor';
import type {
  Audience,
  OpinionFile,
} from '../../domain/legal-opinion/port/legal-opinion.uow';

@Injectable()
export class OpinionDocuments {
  constructor(private readonly access: LegalOpinionAccessPolicy) {}
  async list(actor: AuthorizationActor, id: string, fileId?: string) {
    return this.access.withOpinion(actor, id, 'read', async (tx, o) => {
      const state = o.status.getValue();
      if (state === 'reconciliation_required') throw new NotFoundException();
      const audiences: Audience[] = ['evidence'];
      if (
        actor.roles.includes('admin') ||
        (actor.userId === o.assignedLawyerId?.getValue() &&
          actor.userId !== o.clientId.getValue())
      )
        audiences.push('internal');
      if (state === 'completed') audiences.push('delivered');
      return tx.files(id, audiences, fileId);
    });
  }
  // Check before storage, then lock and check again before saving the link.
  async upload(
    actor: AuthorizationActor | undefined,
    id: string | undefined,
    file?: OpinionFile,
  ) {
    if (!actor || !id || (file && file.uploadedBy !== actor.userId))
      throw new ForbiddenException();
    return this.access.withOpinion(actor, id, 'file', async (tx, o) => {
      if (['cancelled', 'completed', 'rejected'].includes(o.status.getValue()))
        throw new ConflictException('Closed opinion');
      const owner = o.clientId.getValue() === actor.userId;
      if (owner && !actor.roles.includes('client'))
        throw new ForbiddenException();
      if (!file) return;
      await tx.saveFile(id, owner ? 'evidence' : 'internal', file);
      await tx.audit(id, actor.userId, 'document-upload', {
        documentId: file.id,
      });
    });
  }
  async change(
    actor: AuthorizationActor,
    id: string,
    fileId: string,
    action: 'verify' | 'delete' | 'restore',
    correlationId?: string,
    review?: ChangeContext,
  ) {
    requirePermission(actor, ['admin'], 'documents:' + action);
    if (!fileId?.trim()) throw new NotFoundException();
    return this.access.withOpinion(actor, id, 'manage-file', async (tx) => {
      if (
        !(await tx.changeFile(id, fileId, action, {
          ...review,
          actorId: actor.userId,
          correlationId: DocumentPolicy.correlation(
            review?.correlationId ?? correlationId,
          ),
        }))
      )
        throw new NotFoundException();
      await tx.audit(id, actor.userId, 'document-' + action, {
        documentId: fileId,
        ...(action !== 'verify' && correlationId
          ? documentAudit(action, correlationId)
          : {}),
      });
    });
  }
}
