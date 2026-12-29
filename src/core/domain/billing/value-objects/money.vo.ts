// ============================================
// MONEY VALUE OBJECT
// src/core/domain/billing/value-objects/money.vo.ts
// ============================================

import {
  currencyCode,
  discount,
  major,
  units,
  roundRatio,
  formatUnits,
} from '../../payments/amount';
export enum CurrencyEnum {
  SAR = 'SAR',
  USD = 'USD',
  EUR = 'EUR',
  EGP = 'EGP',
}

export class Money {
  private static readonly allowedCurrencies = Object.values(CurrencyEnum);

  private constructor(
    amount: number,
    public readonly currency: CurrencyEnum,
  ) {
    if (amount < 0) throw new Error('Amount cannot be negative');
    currencyCode(currency);
    this.amountMinor = units(amount);
  }
  readonly amountMinor: bigint;
  get amount() {
    return major(this.amountMinor);
  }
  static fromMinor(value: bigint, currency: CurrencyEnum) {
    return new Money(major(value), currency);
  }
  static create(params: { amount: number; currency: string }): Money {
    const normalizedCurrency = params.currency.toUpperCase() as CurrencyEnum;
    if (!Money.allowedCurrencies.includes(normalizedCurrency)) {
      throw new Error(`Invalid currency: ${params.currency}`);
    }
    return new Money(params.amount, normalizedCurrency);
  }

  static fromAmount(
    amount: number,
    currency: CurrencyEnum = CurrencyEnum.EGP,
  ): Money {
    return new Money(amount, currency);
  }

  static zero(currency: CurrencyEnum = CurrencyEnum.EGP): Money {
    return new Money(0, currency);
  }

  // Arithmetic operations
  add(other: Money): Money {
    this.ensureSameCurrency(other);
    return Money.fromMinor(this.amountMinor + other.amountMinor, this.currency);
  }

  subtract(other: Money): Money {
    this.ensureSameCurrency(other);
    const result = major(this.amountMinor - other.amountMinor);
    if (result < 0) {
      throw new Error('Subtraction would result in negative amount');
    }
    return new Money(result, this.currency);
  }

  multiply(factor: number): Money {
    if (factor < 0) {
      throw new Error('Factor cannot be negative');
    }
    return Money.fromMinor(
      roundRatio(this.amountMinor * units(factor), 100n),
      this.currency,
    );
  }

  percentage(percent: number): Money {
    if (percent < 0 || percent > 100) {
      throw new Error('Percentage must be between 0 and 100');
    }
    return Money.fromMinor(discount(this.amountMinor, percent), this.currency);
  }

  // Comparison methods
  isGreaterThan(other: Money): boolean {
    this.ensureSameCurrency(other);
    return this.amount > other.amount;
  }

  isLessThan(other: Money): boolean {
    this.ensureSameCurrency(other);
    return this.amount < other.amount;
  }

  isGreaterThanOrEqual(other: Money): boolean {
    this.ensureSameCurrency(other);
    return this.amount >= other.amount;
  }

  isLessThanOrEqual(other: Money): boolean {
    this.ensureSameCurrency(other);
    return this.amount <= other.amount;
  }

  isZero(): boolean {
    return this.amount === 0;
  }

  isPositive(): boolean {
    return this.amount > 0;
  }

  equals(other: Money): boolean {
    return this.amount === other.amount && this.currency === other.currency;
  }

  private ensureSameCurrency(other: Money): void {
    if (this.currency !== other.currency) {
      throw new Error(
        `Cannot operate on different currencies: ${this.currency} vs ${other.currency}`,
      );
    }
  }

  // Formatting
  format(): string {
    return `${formatUnits(this.amountMinor)} ${this.currency}`;
  }

  toString(): string {
    return this.format();
  }

  toJSON() {
    return {
      amount: this.amount,
      amountMinor: String(this.amountMinor),
      currency: this.currency,
    };
  }
}
