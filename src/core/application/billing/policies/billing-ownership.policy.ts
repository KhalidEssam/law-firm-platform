import { BadRequestException, NotFoundException } from '@nestjs/common';
import type {
  BillingSource,
  BillingTransaction,
  Matter,
} from '../../../domain/billing/ports/billing.uow';
import type { DisputeRelatedEntity } from '../../../domain/billing/entities/dispute.entity';

export async function requireSource(
  tx: BillingTransaction,
  kind: BillingSource,
  id: string,
  ownerId?: string,
) {
  if (!id?.trim() || !(await tx.lockSource(kind, id, ownerId)))
    throw new NotFoundException();
}

const sources: Record<keyof DisputeRelatedEntity, Matter> = {
  consultationId: 'consultation',
  legalOpinionId: 'legal_opinion',
  serviceRequestId: 'service_request',
  litigationCaseId: 'litigation_case',
};

export async function requireMatter(
  tx: BillingTransaction,
  source: DisputeRelatedEntity,
  userId: string,
  creating = false,
) {
  const keys = (Object.keys(sources) as (keyof DisputeRelatedEntity)[]).filter(
    (k) => source[k] != null,
  );
  if (keys.length !== 1 || !source[keys[0]]?.trim()) {
    if (creating)
      throw new BadRequestException('Exactly one related entity is required');
    throw new NotFoundException();
  }
  const kind = sources[keys[0]];
  const id = source[keys[0]]!;
  await requireSource(tx, kind, id, userId);
  return { kind, id };
}
