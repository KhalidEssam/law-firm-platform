export const kinds = [
  'consultations',
  'opinions',
  'litigation',
  'calls',
] as const;
export type Kind = (typeof kinds)[number];
export const isKind = (k: unknown): k is Kind => kinds.some((v) => v === k);
export const operations = [
  'create',
  'edit',
  'submit',
  'message',
  'rate',
  'dispute',
  'accept',
  'reschedule',
  'cancel',
] as const;
export type Operation = (typeof operations)[number];
export const collections = {
  consultations: '/consultation-requests',
  opinions: '/legal-opinion-requests',
  litigation: '/litigation-cases',
  calls: '/call-requests',
};
const prefix = {
  consultations: 'consultation',
  opinions: 'opinion',
  litigation: 'case',
  calls: 'call',
};
const strings = (v: unknown): string[] =>
  Array.isArray(v) && v.every((s) => typeof s === 'string') ? v : [];
export function capabilities(roles: unknown, permissions: unknown) {
  const signed = strings(roles),
    grants = strings(permissions);
  return kinds.flatMap((k) => {
    const p = prefix[k] + ':';
    if (
      !signed.includes(k === 'opinions' ? 'client' : 'subscriber') ||
      !grants.includes(p + 'read')
    )
      return [];
    const allowed =
      k === 'consultations'
        ? ['read', 'create', 'send-message', 'rate', 'dispute', 'cancel']
        : ['read', 'create', 'update'];
    return allowed.map((v) => p + v).filter((v) => grants.includes(v));
  });
}
export function allowed(
  grants: string[],
  kind: Kind,
  op: Operation | 'read' = 'read',
) {
  const action =
    op === 'read' || op === 'create'
      ? op
      : kind !== 'consultations'
        ? 'update'
        : op === 'message'
          ? 'send-message'
          : op;
  return (
    grants.includes(prefix[kind] + ':read') &&
    grants.includes(prefix[kind] + ':' + action)
  );
}
export function available(grants: unknown) {
  return strings(grants);
}
export const statuses = {
  consultations: [
    'pending',
    'assigned',
    'in_progress',
    'awaiting_info',
    'responded',
    'completed',
    'cancelled',
    'disputed',
  ],
  opinions: [
    'draft',
    'submitted',
    'under_review',
    'assigned',
    'research_phase',
    'drafting',
    'internal_review',
    'revision_requested',
    'revising',
    'completed',
    'cancelled',
    'rejected',
    'reconciliation_required',
  ],
  litigation: [
    'pending',
    'quote_sent',
    'quote_accepted',
    'active',
    'closed',
    'cancelled',
  ],
  calls: [
    'pending',
    'assigned',
    'scheduled',
    'rescheduled',
    'in_progress',
    'no_show',
    'completed',
    'cancelled',
  ],
};
