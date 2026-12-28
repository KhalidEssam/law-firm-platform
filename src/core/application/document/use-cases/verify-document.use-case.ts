import {
  Inject,
  Injectable,
  BadRequestException,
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
  ) {
    requirePermission(actor, ['admin', 'verifier'], 'documents:verify');
    Policy.id(id);
    const parent = Policy.parent(query);
    if (
      !verified &&
      (typeof reason !== 'string' || !reason.trim() || reason.length > 2000)
    )
      throw new BadRequestException();
    if (parent && parent.key !== 'serviceRequestId') {
      if (!verified) throw new NotFoundException();
      switch (parent.key) {
        case 'legalOpinionId':
          await this.opinions.change(actor, parent.id, id, 'verify');
          break;
        case 'litigationCaseId':
          await this.litigation.change(actor, parent.id, id, 'verify');
          break;
        case 'supportTicketId':
          await this.tickets.changeFile(actor, parent.id, id, 'verify');
          break;
        default:
          throw new NotFoundException();
      }
    } else await this.repository.review(actor, id, verified, parent?.id);
    return {
      id,
      isVerified: verified,
      verificationStatus: verified ? 'verified' : 'rejected',
    };
  }
  async verifyMultiple(
    actor: Actor,
    ids: string[],
    query: Record<string, unknown>,
  ) {
    requirePermission(actor, ['admin', 'verifier'], 'documents:verify');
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
        await this.repository.review(actor, id, true);
      } catch (error) {
        if (!(error instanceof NotFoundException)) throw error;
        failed.push(id);
      }
    }
    return { verified: ids.length - failed.length, failed };
  }
}
