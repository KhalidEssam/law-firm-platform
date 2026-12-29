import { units, currencyCode, major, roundRatio } from '../../payments/amount';
// core/domain/membership/value-objects/money.vo.ts

export class Money {
  private constructor(
    public readonly amount: number,
    public readonly currency: string,
  ) {
    units(amount);
    currencyCode(currency.toUpperCase());
    if (amount < 0) {
      throw new Error('Amount cannot be negative');
    }
    if (!currency || currency.trim().length === 0) {
      throw new Error('Currency is required');
    }
  }

  static create(params: { amount: number; currency: string }): Money {
    return new Money(params.amount, params.currency);
  }

  // Alternative: Support both formats
  static fromAmount(amount: number, currency: string = 'EGP'): Money {
    return new Money(amount, currency);
  }

  equals(other: Money): boolean {
    return this.amount === other.amount && this.currency === other.currency;
  }

  add(other: Money): Money {
    if (this.currency !== other.currency) {
      throw new Error('Cannot add money with different currencies');
    }
    return new Money(
      major(units(this.amount) + units(other.amount)),
      this.currency,
    );
  }

  subtract(other: Money): Money {
    if (this.currency !== other.currency) {
      throw new Error('Cannot subtract money with different currencies');
    }
    return new Money(
      major(units(this.amount) - units(other.amount)),
      this.currency,
    );
  }

  multiply(factor: number): Money {
    return new Money(
      major(roundRatio(units(this.amount) * units(factor), 100n)),
      this.currency,
    );
  }

  toString(): string {
    return `${this.amount} ${this.currency}`;
  }

  toJSON() {
    return {
      amount: this.amount,
      currency: this.currency,
    };
  }
}
