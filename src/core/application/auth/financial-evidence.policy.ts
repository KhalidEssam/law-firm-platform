import { ForbiddenException, Injectable } from '@nestjs/common';

// Sandbox settlement is isolated from these legacy operations. Keep this
// boundary closed until FIN-01/02/03 can validate and consume evidence atomically.
// Neither an operator grant nor a submitted provider reference is evidence.
@Injectable()
export class FinancialEvidencePolicy {
  requireSettlement(): void {
    throw new ForbiddenException('Independent settlement evidence required');
  }
  // Legacy mutation commands carry no purchase or grant, including for zero-priced tiers.
  requireEntitlement(_price: number): void {
    throw new ForbiddenException('Use a verified membership purchase');
  }
}
