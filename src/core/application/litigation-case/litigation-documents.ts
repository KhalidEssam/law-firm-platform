import { DocumentAccessPolicy as DocumentPolicy } from '../document/document-access.policy';
import type { ChangeContext } from '../../domain/document/ports/document.repository';
import { documentAudit } from '../document/document-access.policy';
import {
  Injectable,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { LitigationAccessPolicy } from './litigation-access.policy';
import {
  type AuthorizationActor,
  requirePermission,
} from '../auth/authorization-actor';
import type { LitigationAudience } from '@prisma/client';
import type { CaseFile } from '../../domain/litigation-case/ports/litigation.uow';

@Injectable()
export class LitigationDocuments {
  constructor(private readonly access: LitigationAccessPolicy) {}
  async list(actor: AuthorizationActor, id: string, fileId?: string) {
    return this.access.withCase(actor, id, 'read', async (tx, o) => {
      const audiences: LitigationAudience[] = ['evidence', 'delivered'];
      if (
        actor.roles.some((r) => r === 'admin' || r === 'platform') ||
        (actor.userId === o.assignedProviderId &&
          actor.userId !== o.subscriberId)
      )
        audiences.push('internal', 'filing');
      return tx.files(id, audiences, fileId);
    });
  }
  // Check before storage, then lock and check again before saving the link.
  async upload(
    actor: AuthorizationActor | undefined,
    id: string | undefined,
    file?: CaseFile,
  ) {
    if (!actor || !id || (file && file.uploadedBy !== actor.userId))
      throw new ForbiddenException();
    return this.access.withCase(actor, id, 'file', async (tx, o) => {
      if (
        ![
          'pending',
          'assigned',
          'quote_sent',
          'quote_accepted',
          'in_progress',
        ].includes(o.status)
      )
        throw new ConflictException('Closed litigation case');
      const owner = o.subscriberId === actor.userId;
      if (owner && !actor.roles.includes('subscriber'))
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
    return this.access.withCase(actor, id, 'manage-file', async (tx) => {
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
