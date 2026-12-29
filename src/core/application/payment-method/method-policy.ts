import { expiry } from '../../domain/payment-method/value-objects/payment-method.vo';
import { BadRequestException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';

export const proofLifetime = 24 * 60 * 60 * 1000;
export function verifiedMethod(
  now = new Date(),
): Prisma.PaymentMethodWhereInput {
  if (process.env.NODE_ENV !== 'test') return { id: { in: [] } };
  return {
    deletedAt: null,
    state: 'verified',
    expiresAt: { gt: now },
    type: { in: ['credit_card', 'debit_card'] },
    verification: {
      state: 'verified',
      verifiedAt: { gte: new Date(now.getTime() - proofLifetime), lte: now },
      consent: {
        scope: 'save_card',
        withdrawnAt: null,
        attempt: {
          provider: 'paymob',
          environment: 'test',
          state: 'settled',
          intent: { state: 'settled', currency: 'EGP' },
          settlement: { currency: 'EGP' },
        },
      },
      token: { provider: 'paymob', environment: 'test', revokedAt: null },
    },
  };
}
export function usableMethod(now = new Date()): Prisma.PaymentMethodWhereInput {
  return {
    ...verifiedMethod(now),
    isActive: true,
    failedAttempts: { lt: 3 },
    user: { profileStatus: 'active', deletedAt: null },
  };
}

export function methodEvent(
  tx: Prisma.TransactionClient,
  userId: string,
  kind: string,
  options: {
    actorId?: string;
    methodId?: string;
    attemptId?: string;
    eventKey?: string;
  } = {},
) {
  return tx.paymentMethodEvent.create({
    data: { userId, kind, actorId: options.actorId ?? userId, ...options },
  });
}

export async function withdraw(tx: Prisma.TransactionClient, methodId: string) {
  const v = await tx.paymentMethodVerification.findUnique({
    where: { methodId },
  });
  if (!v) return;
  const attemptId = v.attemptId,
    now = new Date();
  await tx.paymentMethodConsent.updateMany({
    where: { attemptId, withdrawnAt: null },
    data: { withdrawnAt: now },
  });
  await tx.paymentMethodToken.updateMany({
    where: { attemptId, revokedAt: null },
    data: { revokedAt: now },
  });
  await tx.paymentMethodVerification.update({
    where: { attemptId },
    data: { state: 'revoked' },
  });
  await tx.paymentMethodDelivery.update({
    where: { attemptId },
    data: { nextCheck: null },
  });
}

// Manual additions are display-only, never a gateway credential.
export function displayLabel(value: unknown, limit = 50): value is string {
  return (
    typeof value === 'string' &&
    value.length <= limit &&
    value.replace(/\D/g, '').length <= 4
  );
}
export function displayDetails(
  type: string,
  input: unknown,
  nickname?: string,
) {
  const bad = () => new BadRequestException('Use masked payment metadata only');
  if (nickname !== undefined && !displayLabel(nickname)) throw bad();
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw bad();
  const data = input as Record<string, string>;
  const fields = ['credit_card', 'debit_card', 'mada'].includes(type)
    ? ['cardNumber', 'brand', 'expiryMonth', 'expiryYear']
    : type === 'bank_transfer'
      ? ['accountNumber', 'bankName']
      : ['wallet', 'apple_pay', 'google_pay'].includes(type)
        ? ['walletId', 'walletProvider']
        : [];
  if (
    !Object.keys(data).length ||
    Object.entries(data).some(
      ([k, v]) => !fields.includes(k) || !displayLabel(v, 64) || !v.trim(),
    )
  )
    throw bad();
  for (const k of ['cardNumber', 'accountNumber'])
    if (k in data && !/^\d{4}$/.test(data[k])) throw bad();
  if ('expiryMonth' in data || 'expiryYear' in data) {
    const end = expiry(data.expiryMonth, data.expiryYear);
    if (!end || end <= new Date()) throw bad();
  }
  return data;
}
