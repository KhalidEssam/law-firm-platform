import type {
  AuthProvider,
  IdentityChallengeStatus,
  IdentityOperation,
} from '@prisma/client';

export const CHALLENGE_TTL = 10 * 60_000;
export const PROOF_TTL = 5 * 60_000;

export interface IdentitySession {
  userId: string;
  issuer: string;
  initiatingSubject: string;
  sessionHash: string;
}

export interface IdentityConfirmation extends IdentitySession {
  operation: Exclude<IdentityOperation, 'link' | 'relink'>;
  targetIdentityId: string;
  challengeId: string;
}

export interface ProofRequest {
  issuer: string;
  proofSubject: string;
  connection: string;
  createdAt: Date;
}

export interface NewChallenge extends IdentitySession, ProofRequest {
  operation: IdentityOperation;
  requestedProvider?: AuthProvider | null;
  targetIdentityId: string | null;
  proofIdentityId: string;
  stateHash: string;
  browserHash: string;
  expiresAt: Date;
}

export interface CandidateProof {
  subject: string;
  hint: string;
  verifiedAt: Date;
}

export interface ChallengeView {
  nextAction?: 'verify_provider' | 'confirm';
  candidateHint?: string | null;
  candidateStartedAt?: Date | null;
  id: string;
  operation: IdentityOperation;
  requestedProvider?: AuthProvider | null;
  targetIdentityId: string | null;
  proofIdentityId: string;
  status: IdentityChallengeStatus;
  expiresAt: Date;
}

export abstract class IdentitySessionRevoker {
  abstract assertConfigured(issuer: string): void;
  abstract revoke(issuer: string, subject: string): Promise<void>;
}

export abstract class IdentityChallengeStore {
  abstract listRevoked(
    userId: string,
  ): Promise<
    { id: string; provider: AuthProvider; hint: string; revokedAt: Date }[]
  >;
  abstract reserveRelink(actor: IdentitySession, id: string): Promise<string>;
  abstract completeRelink(
    actor: IdentitySession,
    id: string,
  ): Promise<{ id: string; provider: AuthProvider; isPrimary: boolean }>;
  abstract failRelink(actor: IdentitySession, id: string): Promise<void>;
  abstract startCandidate(
    actor: IdentitySession,
    id: string,
    provider: AuthProvider,
    params: { stateHash: string; browserHash: string; connection: string },
  ): Promise<ChallengeView>;
  abstract confirmLink(
    actor: IdentitySession,
    id: string,
  ): Promise<{ id: string; provider: AuthProvider; isPrimary: boolean }>;
  abstract begin(input: NewChallenge): Promise<ChallengeView>;
  abstract claim(
    stateHash: string,
    browserHash: string,
  ): Promise<
    ProofRequest & {
      id: string;
      requestedProvider?: AuthProvider | null;
      revokedSubject?: string | null;
      candidateStartedAt?: Date | null;
    }
  >;
  abstract finish(
    id: string,
    verifiedAt: Date | null,
    candidate?: CandidateProof,
  ): Promise<void>;
  abstract status(actor: IdentitySession, id: string): Promise<ChallengeView>;
  abstract cancel(actor: IdentitySession, id: string): Promise<void>;
}

export abstract class IdentityProofVerifier {
  abstract authorize(
    issuer: string,
    provider: AuthProvider,
    state: string,
    browserSecret: string,
    candidate?: boolean,
  ): Promise<{ authorizationUrl: string; connection: string }>;
  abstract verifyCandidate(
    proof: ProofRequest,
    provider: AuthProvider,
    code: string,
    state: string,
    browserSecret: string,
  ): Promise<CandidateProof>;
  abstract verify(
    proof: ProofRequest,
    code: string,
    state: string,
    browserSecret: string,
  ): Promise<Date>;
}
