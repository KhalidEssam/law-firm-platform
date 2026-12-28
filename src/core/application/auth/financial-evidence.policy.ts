import { ForbiddenException, Injectable } from '@nestjs/common';

// No independent gateway receipt or entitlement ledger exists yet. Keep this
// boundary closed until FIN-01/02/03 can validate and consume evidence atomically.
// Neither an operator grant nor a submitted provider reference is evidence.
@Injectable()
export class FinancialEvidencePolicy {
  requireSettlement(): void {
    throw new ForbiddenException('Independent settlement evidence required');
  }
  requireEntitlement(price: number): void {
    if (price !== 0)
      throw new ForbiddenException(
        'Paid membership requires a verified entitlement',
      );
  }
}
