import type {
  LitigationCase as CaseRecord,
  LitigationSettlement,
  Currency,
} from '@prisma/client';

export type LitigationCase = CaseRecord;
export class InvalidCaseTransition extends Error {}
function requireState(
  condition: unknown,
  message = 'Invalid case transition',
): asserts condition {
  if (!condition) throw new InvalidCaseTransition(message);
}

export function caseStatus(status: CaseRecord['status']) {
  if (status === 'assigned') return 'pending';
  if (status === 'in_progress') return 'active';
  return status;
}
export function paymentState(status: CaseRecord['paymentStatus']) {
  return status === null || status === 'partially_refunded'
    ? 'reconciliation_required'
    : status;
}

// Methods change a transaction-local snapshot. Persistence applies only editable fields.
export class LitigationWorkflow {
  constructor(
    readonly record: CaseRecord,
    private readonly evidence: LitigationSettlement | null,
  ) {
    const c = record;
    requireState(
      !c.deletedAt &&
        paymentState(c.paymentStatus) !== 'reconciliation_required',
      'Reconciliation required',
    );
    requireState(
      !c.assignedProviderId || c.assignedProviderId !== c.subscriberId,
    );
    const pending = caseStatus(c.status) === 'pending';
    if (pending) {
      requireState(
        c.quoteAmount === null &&
          !c.quoteIssuerId &&
          !c.quoteValidUntil &&
          !c.quoteIssuedAt &&
          !c.quoteDetails &&
          (c.quoteVersion === 0 || !!c.quoteInvalidatedAt),
        'Reconcile prior quote',
      );
    } else if (c.status !== 'cancelled') {
      requireState(
        c.quoteVersion > 0 &&
          !!c.assignedProviderId &&
          c.quoteIssuerId === c.assignedProviderId &&
          !!c.quoteIssuedAt &&
          !c.quoteInvalidatedAt &&
          c.quoteAmount &&
          c.quoteAmount > 0 &&
          c.quoteCurrency &&
          c.quoteValidUntil &&
          c.quoteIssuedAt < c.quoteValidUntil,
        'Reconcile quote',
      );
    }
    if (pending || c.status === 'quote_sent') {
      requireState(
        !c.quoteAcceptedAt && !c.quoteAcceptedBy && !c.acceptedQuoteVersion,
      );
    } else if (c.status !== 'cancelled') {
      requireState(
        c.quoteAcceptedBy === c.subscriberId &&
          c.acceptedQuoteVersion === c.quoteVersion &&
          c.quoteAcceptedAt &&
          c.quoteIssuedAt &&
          c.quoteAcceptedAt >= c.quoteIssuedAt &&
          c.quoteValidUntil &&
          c.quoteAcceptedAt < c.quoteValidUntil &&
          c.quoteAcceptedAt <= new Date(),
        'Reconcile acceptance',
      );
    }
  }

  private unpaid() {
    const c = this.record;
    requireState(
      c.paymentStatus === 'pending' &&
        !c.paymentReference &&
        !c.refundReference &&
        !this.evidence,
      'Resolve payment first',
    );
  }
  private editable() {
    this.unpaid();
    requireState(
      ['pending', 'assigned', 'quote_sent'].includes(this.record.status),
    );
  }
  private invalidate(reason: string) {
    const c = this.record;
    if (c.status !== 'quote_sent') return;
    c.quoteInvalidatedAt = new Date();
    c.quoteInvalidationReason = reason;
    c.quoteIssuerId = null;
    c.quoteIssuedAt = null;
    c.quoteAmount = null;
    c.quoteCurrency = null;
    c.quoteDetails = null;
    c.quoteValidUntil = null;
    c.status = 'pending';
  }
  edit(
    fields: Partial<
      Pick<CaseRecord, 'title' | 'description' | 'courtName' | 'caseDetails'>
    >,
  ) {
    this.editable();
    this.invalidate('edited');
    const c = this.record;
    c.title = fields.title ?? c.title;
    c.description = fields.description ?? c.description;
    c.courtName = fields.courtName ?? c.courtName;
    c.caseDetails = fields.caseDetails ?? c.caseDetails;
  }
  assignProvider(target: string) {
    this.editable();
    requireState(
      !this.record.assignedProviderId && target !== this.record.subscriberId,
    );
    this.record.assignedProviderId = target;
  }
  reassignProvider(target: string) {
    this.editable();
    requireState(
      this.record.assignedProviderId &&
        target !== this.record.assignedProviderId &&
        target !== this.record.subscriberId,
    );
    this.invalidate('reassigned');
    this.record.assignedProviderId = target;
  }
  sendQuote(
    issuer: string,
    amount: number,
    currency: Currency,
    until: Date,
    details: CaseRecord['quoteDetails'],
  ) {
    this.editable();
    const c = this.record;
    const now = new Date();
    requireState(
      c.assignedProviderId === issuer &&
        amount > 0 &&
        Number.isFinite(amount) &&
        until > now,
      'Invalid or expired quote',
    );
    c.quoteVersion++;
    c.quoteIssuerId = issuer;
    c.quoteIssuedAt = now;
    c.quoteInvalidatedAt = null;
    c.quoteInvalidationReason = null;
    c.quoteAmount = amount;
    c.quoteCurrency = currency;
    c.quoteDetails = details;
    c.quoteValidUntil = until;
    c.status = 'quote_sent';
  }
  acceptQuote(owner: string, version: number) {
    this.unpaid();
    const c = this.record;
    const now = new Date();
    requireState(
      c.status === 'quote_sent' &&
        owner === c.subscriberId &&
        version === c.quoteVersion &&
        c.quoteIssuedAt &&
        now >= c.quoteIssuedAt &&
        c.quoteValidUntil &&
        now < c.quoteValidUntil,
      'Stale or expired quote',
    );
    c.acceptedQuoteVersion = version;
    c.quoteAcceptedBy = owner;
    c.quoteAcceptedAt = now;
    c.status = 'quote_accepted';
  }
  private verify(reference: string | null, refund = false) {
    const c = this.record,
      s = this.evidence;
    requireState(
      s &&
        reference &&
        reference === s.paymentReference &&
        s.caseId === c.id &&
        s.subscriberId === c.subscriberId &&
        s.providerId === c.assignedProviderId &&
        s.quoteVersion === c.quoteVersion &&
        c.quoteAmount &&
        s.amount.equals(c.quoteAmount) &&
        s.currency === c.quoteCurrency &&
        !s.reversedAt &&
        c.quoteAcceptedAt &&
        s.verifiedAt >= c.quoteAcceptedAt &&
        s.verifiedAt <= new Date(),
      'Verified settlement required',
    );
    if (refund) {
      requireState(
        s.refundedAt &&
          s.refundedAt >= s.verifiedAt &&
          s.refundedAt <= new Date() &&
          s.refundAmount?.equals(s.amount) &&
          s.refundReference &&
          s.refundReference !== reference,
        'Verified full refund required',
      );
    } else
      requireState(
        !s.refundedAt &&
          !s.refundAmount &&
          !s.refundReference &&
          !c.refundReference,
      );
    return s;
  }
  markPaid(reference: string, amount?: number, currency?: Currency) {
    const c = this.record;
    requireState(
      c.status === 'quote_accepted' &&
        c.paymentStatus === 'pending' &&
        !c.paymentReference,
    );
    const s = this.verify(reference);
    requireState(
      (amount === undefined || s.amount.equals(amount)) &&
        (currency === undefined || currency === s.currency),
      'Settlement mismatch',
    );
    c.paymentStatus = 'paid';
    c.paymentReference = s.paymentReference;
  }
  activate() {
    const c = this.record;
    requireState(c.status === 'quote_accepted' && c.paymentStatus === 'paid');
    this.verify(c.paymentReference);
    c.status = 'in_progress';
  }
  close() {
    const c = this.record;
    requireState(c.status === 'in_progress' && c.paymentStatus === 'paid');
    this.verify(c.paymentReference);
    c.status = 'closed';
    c.closedAt = new Date();
  }
  refund(reference: string) {
    const c = this.record;
    requireState(
      ['quote_accepted', 'in_progress', 'closed'].includes(c.status) &&
        c.paymentStatus === 'paid' &&
        !c.refundReference,
    );
    const s = this.verify(c.paymentReference, true);
    requireState(s.refundReference === reference);
    c.paymentStatus = 'refunded';
    c.refundReference = reference;
    if (c.status === 'in_progress') c.status = 'cancelled';
  }
  cancel() {
    const c = this.record;
    requireState(
      ['pending', 'assigned', 'quote_sent', 'quote_accepted'].includes(
        c.status,
      ),
    );
    if (c.paymentStatus === 'refunded') {
      requireState(
        c.status === 'quote_accepted' &&
          this.verify(c.paymentReference, true).refundReference ===
            c.refundReference,
      );
    } else this.unpaid();
    this.invalidate('cancelled');
    c.status = 'cancelled';
  }
  remove() {
    const c = this.record;
    requireState(
      ['pending', 'assigned', 'closed', 'cancelled'].includes(c.status),
    );
    if (c.paymentStatus === 'refunded')
      requireState(
        this.verify(c.paymentReference, true).refundReference ===
          c.refundReference,
      );
    else if (c.paymentStatus === 'paid' && c.status === 'closed')
      this.verify(c.paymentReference);
    else this.unpaid();
    c.deletedAt = new Date();
  }
}
