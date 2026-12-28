import { randomInt } from 'node:crypto';
// ============================================
// VALUE OBJECT 2: OPINION NUMBER
// Human-readable reference number for Legal Opinion Requests
// ============================================

// import { DomainException } from '../shared/domain-exception';

/** Date plus a numeric suffix. The unique database constraint enforces uniqueness. */
export class OpinionNumber {
  private readonly value: string;
  private static readonly PREFIX = 'OP';

  private constructor(value: string) {
    if (!value.trim()) throw new Error('Opinion number required');
    this.value = value;
  }

  // Factory method: Generate new opinion number
  static generate(date?: Date, sequence?: number): OpinionNumber {
    const now = date || new Date();

    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const day = String(now.getDate()).padStart(2, '0');

    const seq = sequence ?? randomInt(1, 1000000000);
    const sequenceStr = String(seq).padStart(4, '0');

    const opinionNumber = `${OpinionNumber.PREFIX}-${year}${month}${day}-${sequenceStr}`;

    return new OpinionNumber(opinionNumber);
  }

  // Factory method: Create from existing value (reconstitution from DB)
  static create(value: string): OpinionNumber {
    return new OpinionNumber(value);
  }

  // Get the raw value
  getValue(): string {
    return this.value;
  }

  // Extract date from opinion number
  getDate(): Date {
    const datePart = this.value.split('-')[1]; // YYYYMMDD
    const year = parseInt(datePart.substring(0, 4));
    const month = parseInt(datePart.substring(4, 6)) - 1;
    const day = parseInt(datePart.substring(6, 8));

    return new Date(year, month, day);
  }

  // Extract sequence number
  getSequence(): number {
    const sequencePart = this.value.split('-')[2];
    return parseInt(sequencePart);
  }

  // Value object equality
  equals(other: OpinionNumber): boolean {
    if (!other) return false;
    return this.value === other.value;
  }

  // String representation
  toString(): string {
    return this.value;
  }

  // Display format for UI
  toDisplayString(): string {
    return this.value;
  }
}
