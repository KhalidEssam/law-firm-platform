import type { ConsultationRequest } from '../../domain/consultation/value-objects/consultation-request-domain';
import type { ConsultationRequestResponseDTO } from './consultation request.dtos';
export function consultationResponse(
  consultation: ConsultationRequest,
): ConsultationRequestResponseDTO {
  return {
    id: consultation.id.getValue(),
    requestNumber: consultation.requestNumber.getValue(),
    subscriberId: consultation.subscriberId?.getValue() || '',
    assignedProviderId: consultation.assignedProviderId?.getValue(),
    consultationType: consultation.consultationType.getValue(),
    category: consultation.category?.getValue(),
    subject: consultation.subject.getValue(),
    description: consultation.description.getValue(),
    urgency: consultation.urgency.getValue(),
    status: consultation.status.getValue(),
    submittedAt: consultation.submittedAt,
    assignedAt: consultation.assignedAt,
    respondedAt: consultation.respondedAt,
    completedAt: consultation.completedAt,
    slaDeadline: consultation.slaDeadline,
    slaStatus: consultation.slaStatus?.getValue(),
    createdAt: consultation.createdAt,
    updatedAt: consultation.updatedAt,
  };
}
