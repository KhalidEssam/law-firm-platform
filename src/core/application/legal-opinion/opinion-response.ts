import { units } from '../../domain/payments/amount';
import type { LegalOpinionRequest } from '../../domain/legal-opinion/entities/legal-opinion-request.entity';
import type { OpinionRequestResponseDto } from './legal-opinion-request.dtos';
export function opinionResponse(
  opinion: LegalOpinionRequest,
): OpinionRequestResponseDto {
  return {
    id: opinion.id.getValue(),
    opinionNumber: opinion.opinionNumber.toString(),
    clientId: opinion.clientId.getValue(),
    assignedLawyerId: opinion.assignedLawyerId?.getValue(),
    opinionType: opinion.opinionType.getValue(),
    subject: opinion.subject.getValue(),
    legalQuestion: opinion.legalQuestion.getValue(),
    backgroundContext: opinion.backgroundContext.getValue(),
    relevantFacts: opinion.relevantFacts.getValue(),
    specificIssues: opinion.specificIssues?.getValue(),
    jurisdiction: {
      country: opinion.jurisdiction.getCountry(),
      region: opinion.jurisdiction.getRegion(),
      city: opinion.jurisdiction.getCity(),
      legalSystem: opinion.jurisdiction.getLegalSystem(),
    },
    priority: opinion.priority.getValue(),
    requestedDeliveryDate: opinion.requestedDeliveryDate?.toISOString(),
    actualDeliveryDate: opinion.actualDeliveryDate?.toISOString(),
    status: opinion.status.getValue(),
    draftVersion: opinion.draftVersion,
    finalVersion: opinion.finalVersion,
    deliveryFormat: opinion.deliveryFormat.getValue(),
    includeExecutiveSummary: opinion.includeExecutiveSummary,
    includeCitations: opinion.includeCitations,
    includeRecommendations: opinion.includeRecommendations,
    estimatedCost: opinion.estimatedCost
      ? {
          amount: opinion.estimatedCost.getAmount(),
          amountMinor: String(units(opinion.estimatedCost.getAmount())),
          currency: opinion.estimatedCost.getCurrency(),
        }
      : undefined,
    finalCost: opinion.finalCost
      ? {
          amount: opinion.finalCost.getAmount(),
          amountMinor: String(units(opinion.finalCost.getAmount())),
          currency: opinion.finalCost.getCurrency(),
        }
      : undefined,
    isPaid: opinion.isPaid,
    submittedAt: opinion.submittedAt?.toISOString(),
    assignedAt: opinion.assignedAt?.toISOString(),
    completedAt: opinion.completedAt?.toISOString(),
    expectedCompletionDate: opinion.expectedCompletionDate?.toISOString(),
    confidentialityLevel: opinion.confidentialityLevel.getValue(),
    isUrgent: opinion.isUrgent,
    createdAt: opinion.createdAt.toISOString(),
    updatedAt: opinion.updatedAt.toISOString(),
  };
}
