import { Role, Permission } from '../../../../authorization/catalog';
import {
  Inject,
  Injectable,
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import {
  requirePermission,
  type AuthorizationActor as Actor,
} from '../../auth/authorization-actor';
import { SupportTicketAccessPolicy } from '../../support-ticket/support-ticket-access.policy';
import { LitigationDocuments } from '../../litigation-case/litigation-documents';
import { OpinionDocuments } from '../../legal-opinion/opinion-documents';
import {
  DOCUMENT_REPOSITORY,
  type IDocumentRepository,
  type ChangeContext,
} from '../../../domain/document/ports/document.repository';
import { DocumentAccessPolicy as Policy } from '../document-access.policy';
@Injectable()
export class VerifyDocumentUseCase {
  constructor(
    @Inject(DOCUMENT_REPOSITORY)
    private readonly repository: IDocumentRepository,
    private readonly opinions: OpinionDocuments,
    private readonly litigation: LitigationDocuments,
    private readonly tickets: SupportTicketAccessPolicy,
  ) {}
  async change(
    actor: Actor,
    id: string,
    query: Record<string, unknown>,
    verified: boolean,
    reason?: string,
    notes?: string,
    action?: string,
    correlation?: string,
  ) {
    requirePermission(
      actor,
      ['admin', Role.VERIFIER],
      Permission.DOCUMENTS_VERIFY,
    );
    Policy.id(id);
    const parent = Policy.parent(query);
    if (
      !verified &&
      (typeof reason !== 'string' || !reason.trim() || reason.length > 2000)
    )
      throw new BadRequestException();
    if (
      notes !== undefined &&
      (typeof notes !== 'string' || !notes.trim() || notes.length > 2000)
    )
      throw new BadRequestException();
    if (
      action !== undefined &&
      (!verified || !['expire', 'reopen'].includes(action))
    )
      throw new BadRequestException();
    const decision = !verified
      ? 'rejected'
      : action === 'expire'
        ? 'expired'
        : action === 'reopen'
          ? 'pending'
          : 'verified';
    const context: ChangeContext = {
      actorId: actor.userId,
      correlationId: Policy.correlation(correlation),
      decision,
      reason: verified ? undefined : reason?.trim(),
      notes: notes?.trim(),
    };
    if (parent && parent.key !== 'serviceRequestId') {
      if (action) throw new BadRequestException();
      if (!verified) throw new NotFoundException();
      switch (parent.key) {
        case 'legalOpinionId':
          await this.opinions.change(
            actor,
            parent.id,
            id,
            'verify',
            undefined,
            context,
          );
          break;
        case 'litigationCaseId':
          await this.litigation.change(
            actor,
            parent.id,
            id,
            'verify',
            undefined,
            context,
          );
          break;
        case 'supportTicketId':
          await this.tickets.changeFile(
            actor,
            parent.id,
            id,
            'verify',
            undefined,
            context,
          );
          break;
        default:
          throw new NotFoundException();
      }
    } else await this.repository.review(actor, id, context, parent?.id);
    return {
      id,
      isVerified: decision === 'verified',
      verificationStatus: decision,
    };
  }
  async verifyMultiple(
    actor: Actor,
    ids: string[],
    query: Record<string, unknown>,
  ) {
    requirePermission(
      actor,
      ['admin', Role.VERIFIER],
      Permission.DOCUMENTS_VERIFY,
    );
    Policy.empty(query);
    if (
      !Array.isArray(ids) ||
      !ids.length ||
      ids.length > 100 ||
      new Set(ids).size !== ids.length
    )
      throw new BadRequestException();
    for (const id of ids) Policy.id(id);
    const failed: string[] = [];
    for (const id of ids) {
      try {
        await this.repository.review(actor, id, {
          actorId: actor.userId,
          correlationId: Policy.correlation(),
          decision: 'verified',
        });
      } catch (error) {
        if (
          !(
            error instanceof NotFoundException ||
            error instanceof ForbiddenException ||
            error instanceof ConflictException
          )
        )
          throw error;
        failed.push(id);
      }
    }
    return { verified: ids.length - failed.length, failed };
  }
}
