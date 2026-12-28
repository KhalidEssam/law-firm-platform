import type { CallRequest } from '../../../domain/call-request/entities/call-request.entity';
import type { CallSummary } from '../../../domain/call-request/ports';

export type CallOverviewDto = CallSummary &
  Pick<
    CallRequest,
    | 'subscriberId'
    | 'assignedProviderId'
    | 'actualDuration'
    | 'callStartedAt'
    | 'callEndedAt'
    | 'completedAt'
    | 'updatedAt'
  >;
export type CallParticipantDto = CallOverviewDto &
  Pick<
    CallRequest,
    | 'purpose'
    | 'consultationType'
    | 'preferredDate'
    | 'preferredTime'
    | 'callPlatform'
  > & { callLink?: string; recordingAvailable: boolean };
export interface ProviderAvailabilityDto {
  isAvailable: boolean;
}

function summary(c: CallRequest): CallSummary {
  const {
    id,
    requestNumber,
    status,
    scheduledAt,
    scheduledDuration,
    createdAt,
  } = c;
  return {
    id,
    requestNumber,
    status,
    scheduledAt,
    scheduledDuration,
    createdAt,
  };
}
export function overview(c: CallRequest): CallOverviewDto {
  const {
    subscriberId,
    assignedProviderId,
    actualDuration,
    callStartedAt,
    callEndedAt,
    completedAt,
    updatedAt,
  } = c;
  return {
    ...summary(c),
    subscriberId,
    assignedProviderId,
    actualDuration,
    callStartedAt,
    callEndedAt,
    completedAt,
    updatedAt,
  };
}

export function participant(
  c: CallRequest,
  canJoin: boolean,
  recordingAvailable: boolean,
): CallParticipantDto {
  const {
    purpose,
    consultationType,
    preferredDate,
    preferredTime,
    callPlatform,
  } = c;
  return {
    ...overview(c),
    purpose,
    consultationType,
    preferredDate,
    preferredTime,
    callPlatform,
    ...(canJoin && c.callLink ? { callLink: c.callLink } : {}),
    recordingAvailable,
  };
}
