import { randomUUID } from 'node:crypto';
import { ServiceUnavailableException } from '@nestjs/common';
import type { PrismaService } from '../../../../prisma/prisma.service';
import { MembershipEntitlementWorker } from './membership-entitlement.worker';
import { MembershipPurchaseService } from './membership-purchase.service';
import { MembershipEntitlementService } from './membership-entitlement.service';
import { TestPaymob } from '../../../../../test/support/test-paymob';

describe('FIN-02 production boundaries', () => {
  it('rejects paid enrollment and leaves the provider idle even if a test adapter is supplied', async () => {
    const before = process.env.NODE_ENV;
    try {
      process.env.NODE_ENV = 'production';
      const gateway = new TestPaymob();
      const actor = {
        userId: randomUUID(),
        status: 'active' as const,
        permissions: [],
        roles: ['user'],
      };
      const tx = {
        $queryRaw: jest.fn(),
        user: { findFirst: jest.fn().mockResolvedValue({ id: actor.userId }) },
        membership: {
          findMany: jest.fn().mockResolvedValue([]),
          create: jest.fn(),
        },
        membershipPurchase: {
          findUnique: jest.fn().mockResolvedValue(null),
          findMany: jest.fn(),
          create: jest.fn(),
        },
        membershipTier: {
          findFirst: jest.fn().mockResolvedValue({
            id: 1,
            currency: 'EGP',
            price: 100,
            freeEnrollment: false,
          }),
        },
      };
      const db = {
        ...tx,
        $transaction: (fn: (client: typeof tx) => Promise<unknown>) => fn(tx),
      } as unknown as PrismaService;
      for (const provider of [null, gateway.gateway]) {
        const grants = new MembershipEntitlementService(provider);
        const purchase = new MembershipPurchaseService(db, grants, provider);
        await expect(
          purchase.create(actor, 1, 'activate', randomUUID()),
        ).rejects.toBeInstanceOf(ServiceUnavailableException);
        await new MembershipEntitlementWorker(db, grants, null, provider).run();
      }
      expect(tx.membership.create).not.toHaveBeenCalled();
      expect(tx.membershipPurchase.create).not.toHaveBeenCalled();
      expect(tx.membershipPurchase.findMany).not.toHaveBeenCalled();
      expect(gateway.orders.size).toBe(0);
    } finally {
      process.env.NODE_ENV = before;
    }
  });
});
