import crypto from 'crypto';

export class MembershipCouponRedemption {
  private constructor(
    public readonly id: string,
    public readonly membershipId: string,
    public readonly couponId: string,
    public readonly redeemedAt: Date,
    public readonly terms?: {
      priceMinor: bigint;
      discountAmountMinor: bigint;
      currency: import('@prisma/client').Currency;
      tierId: number;
    },
  ) {}

  static rehydrate(row: import('@prisma/client').MembershipCouponRedemption) {
    const { priceMinor, discountAmountMinor, currency, tierId } = row;
    const terms =
      priceMinor !== null &&
      discountAmountMinor !== null &&
      currency !== null &&
      tierId !== null
        ? { priceMinor, discountAmountMinor, currency, tierId }
        : undefined;
    return new MembershipCouponRedemption(
      row.id,
      row.membershipId,
      row.couponId,
      row.redeemedAt,
      terms,
    );
  }
  static create(props: {
    membershipId: string;
    couponId: string;
    terms?: MembershipCouponRedemption['terms'];
  }): MembershipCouponRedemption {
    return new MembershipCouponRedemption(
      crypto.randomUUID(),
      props.membershipId,
      props.couponId,
      new Date(),
      props.terms,
    );
  }
}
