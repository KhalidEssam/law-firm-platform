import type { AuthProvider } from '@prisma/client';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import { IdentityStore } from '../ports/identity-store.port';
import {
  CHALLENGE_TTL,
  IdentityChallengeStore,
  IdentityProofVerifier,
  IdentitySessionRevoker,
  type IdentitySession,
  type CandidateProof,
} from '../ports/identity-challenge.port';

function digest(value: string) {
  return createHash('sha256').update(value).digest('hex');
}

@Injectable()
export class IdentityChallengeUseCase {
  constructor(
    private readonly identities: IdentityStore,
    private readonly challenges: IdentityChallengeStore,
    private readonly proof: IdentityProofVerifier,
    private readonly revoker: IdentitySessionRevoker,
  ) {}

  async begin(
    actor: IdentitySession,
    targetIdentityId: string | null,
    action:
      | { operation: 'unlink'; proofIdentityId: string }
      | { operation: 'set_primary' }
      | { operation: 'relink' }
      | { operation: 'link'; provider: AuthProvider },
  ) {
    const links = await this.identities.listActive(actor.userId);
    const target = links.find((link) => link.id === targetIdentityId);
    if (action.operation !== 'link' && action.operation !== 'relink' && !target)
      throw new NotFoundException('Identity not found');
    const current = links.find(
      (link) => link.providerUserId === actor.initiatingSubject,
    );
    if (!current) throw new ForbiddenException();
    if (action.operation === 'unlink' && links.length < 2)
      throw new ConflictException('Keep at least one login method.');
    if (action.operation === 'relink')
      this.revoker.assertConfigured(actor.issuer);
    const proofLink =
      action.operation === 'unlink'
        ? links.find((link) => link.id === action.proofIdentityId)
        : current;
    if (!proofLink) throw new NotFoundException('Identity not found');
    if (action.operation === 'unlink' && proofLink.id === targetIdentityId)
      throw new BadRequestException(
        'Verify a login method that will remain connected.',
      );
    const state = randomBytes(32).toString('base64url');
    const browserSecret = randomBytes(32).toString('base64url');
    const { authorizationUrl, connection } = await this.proof.authorize(
      actor.issuer,
      proofLink.provider,
      state,
      browserSecret,
    );
    const createdAt = new Date();
    const challenge = await this.challenges.begin({
      ...actor,
      targetIdentityId: action.operation === 'link' ? null : targetIdentityId,
      requestedProvider: action.operation === 'link' ? action.provider : null,
      operation: action.operation,
      proofIdentityId: proofLink.id,
      proofSubject: proofLink.providerUserId,
      connection,
      stateHash: digest(state),
      browserHash: digest(browserSecret),
      createdAt,
      expiresAt: new Date(createdAt.getTime() + CHALLENGE_TTL),
    });
    return { browserSecret, response: { ...challenge, authorizationUrl } };
  }

  async startCandidate(actor: IdentitySession, id: string) {
    const challenge = await this.challenges.status(actor, id);
    if (
      (challenge.operation !== 'link' && challenge.operation !== 'relink') ||
      challenge.status !== 'verified' ||
      challenge.candidateStartedAt ||
      !challenge.requestedProvider
    )
      throw new ForbiddenException('Verify your current login first');
    const state = randomBytes(32).toString('base64url');
    const browserSecret = randomBytes(32).toString('base64url');
    const { authorizationUrl, connection } = await this.proof.authorize(
      actor.issuer,
      challenge.requestedProvider,
      state,
      browserSecret,
      true,
    );
    const updated = await this.challenges.startCandidate(
      actor,
      id,
      challenge.requestedProvider,
      {
        stateHash: digest(state),
        browserHash: digest(browserSecret),
        connection,
      },
    );
    return { browserSecret, response: { ...updated, authorizationUrl } };
  }

  listRevoked(actor: IdentitySession) {
    return this.challenges.listRevoked(actor.userId);
  }

  async confirmRelink(actor: IdentitySession, id: string) {
    this.revoker.assertConfigured(actor.issuer);
    const subject = await this.challenges.reserveRelink(actor, id);
    // Do not hold a database transaction over either Management API request.
    try {
      await this.revoker.revoke(actor.issuer, subject);
    } catch {
      await this.challenges.failRelink(actor, id);
      throw new ServiceUnavailableException(
        'Could not invalidate previous sessions',
      );
    }
    try {
      return await this.challenges.completeRelink(actor, id);
    } catch (error) {
      await this.challenges.failRelink(actor, id);
      throw error;
    }
  }

  confirmLink(actor: IdentitySession, id: string) {
    return this.challenges.confirmLink(actor, id);
  }

  async callback(
    state: string | undefined,
    code: string | undefined,
    browserSecret: string | undefined,
  ) {
    const valid = /^[A-Za-z0-9_-]{43}$/;
    if (
      !state ||
      !browserSecret ||
      !valid.test(state) ||
      !valid.test(browserSecret)
    )
      throw new ForbiddenException();
    // Claim exactly once before the remote exchange. Invalid browsers cannot burn a request.
    const proof = await this.challenges.claim(
      digest(state),
      digest(browserSecret),
    );
    let verifiedAt: Date;
    let candidate: CandidateProof | undefined;
    try {
      if (!code || code.length > 4096) throw new ForbiddenException();
      if (proof.candidateStartedAt && proof.requestedProvider) {
        candidate = await this.proof.verifyCandidate(
          { ...proof, createdAt: proof.candidateStartedAt },
          proof.requestedProvider,
          code,
          state,
          browserSecret,
        );
        if (
          candidate.subject === proof.proofSubject ||
          (proof.revokedSubject != null &&
            candidate.subject !== proof.revokedSubject)
        )
          throw new ForbiddenException();
        verifiedAt = candidate.verifiedAt;
      } else {
        verifiedAt = await this.proof.verify(proof, code, state, browserSecret);
      }
    } catch {
      await this.challenges.finish(proof.id, null);
      throw new ForbiddenException('Identity verification failed');
    }
    if (candidate)
      await this.challenges.finish(proof.id, verifiedAt, candidate);
    else await this.challenges.finish(proof.id, verifiedAt);
  }

  status(actor: IdentitySession, id: string) {
    return this.challenges.status(actor, id);
  }
  cancel(actor: IdentitySession, id: string) {
    return this.challenges.cancel(actor, id);
  }
}
