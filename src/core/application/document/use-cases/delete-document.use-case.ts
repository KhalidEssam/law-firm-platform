import { Inject, Injectable, BadRequestException } from '@nestjs/common';
import type { AuthorizationActor } from '../../auth/authorization-actor';
import { requirePermission } from '../../auth/authorization-actor';
import { ConsultationAccessPolicy } from '../../consultation/policies/consultation-access.policy';
import { OpinionDocuments } from '../../legal-opinion/opinion-documents';
import { LitigationDocuments } from '../../litigation-case/litigation-documents';
import { SupportTicketAccessPolicy } from '../../support-ticket/support-ticket-access.policy';
import {
  DocumentAccessPolicy as Policy,
  DOCUMENT_LIFECYCLE,
  type DocumentAction,
  type DocumentLifecycle,
} from '../document-access.policy';

@Injectable()
export class DeleteDocumentUseCase {
  constructor(
    @Inject(DOCUMENT_LIFECYCLE) private readonly lifecycle: DocumentLifecycle,
    private readonly consultations: ConsultationAccessPolicy,
    private readonly opinions: OpinionDocuments,
    private readonly litigation: LitigationDocuments,
    private readonly tickets: SupportTicketAccessPolicy,
  ) {}
  async execute(
    actor: AuthorizationActor,
    documentId: string,
    action: DocumentAction,
    query: Record<string, unknown>,
    correlation?: string,
  ) {
    Policy.id(documentId);
    if (action !== 'delete' && action !== 'restore')
      throw new BadRequestException('Invalid document operation');
    const parent = Policy.parent(query);
    const correlationId = Policy.correlation(correlation);
    if (parent) requirePermission(actor, ['admin'], 'documents:' + action);
    switch (parent?.key) {
      case 'consultationId':
        return this.consultations.changeDocument(
          actor,
          parent.id,
          documentId,
          action,
          correlationId,
        );
      case 'legalOpinionId':
        return this.opinions.change(
          actor,
          parent.id,
          documentId,
          action,
          correlationId,
        );
      case 'litigationCaseId':
        return this.litigation.change(
          actor,
          parent.id,
          documentId,
          action,
          correlationId,
        );
      case 'supportTicketId':
        return this.tickets.changeFile(
          actor,
          parent.id,
          documentId,
          action,
          correlationId,
        );
    }
    const command = {
      actor,
      documentId,
      action,
      serviceRequestId: parent?.id,
      correlationId,
    };
    Policy.authorize(command);
    await this.lifecycle.change(command);
  }
  deleteByRequest(
    actor: AuthorizationActor,
    requestType: string,
    requestId: string,
    correlation?: string,
  ) {
    const serviceRequestId = Policy.bulk(requestType, requestId);
    const command = {
      actor,
      action: 'delete-bulk' as const,
      serviceRequestId,
      correlationId: Policy.correlation(correlation),
    };
    Policy.authorize(command);
    return this.lifecycle.change(command);
  }
}
