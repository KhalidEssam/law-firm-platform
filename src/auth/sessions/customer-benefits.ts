import type {
  BillingCycle,
  MembershipLifecycle,
  Prisma,
  PurchaseState,
} from '@prisma/client';
import {
  allowances,
  annualStart,
  type Allowance,
} from '../../core/application/membership/entitlements/membership-period';
import {
  effectiveLimit,
  serviceCodes,
} from '../../core/application/membership/entitlements/membership-quota';

type Terms = { tierName: string; billingCycle: BillingCycle };
export type Snapshot = {
  plan: {
    lifecycle: MembershipLifecycle;
    isActive: boolean;
    startDate: string;
    endDate: string | null;
    autoRenew: boolean;
    ts: string;
  } | null;
  recent: (Terms & { state: PurchaseState }) | null;
  grants: (Terms & {
    terms: Prisma.JsonValue;
    startsAt: string;
    endsAt: string;
  })[];
  windows: (Allowance & {
    current: boolean;
    reserved?: number;
    startsAt: string;
    endsAt: string;
    used: number;
  })[];
};
// Prisma stores these timestamps without a zone, in UTC.
export function utc(value: string) {
  return new Date(value + 'Z').toISOString();
}

export function benefits(snapshot: Snapshot) {
  const { plan: m, grants, windows, recent } = snapshot;
  const now = m ? new Date(utc(m.ts)) : null;
  const grant = grants.length === 1 ? grants[0] : undefined;
  let status: MembershipLifecycle | 'none' | 'unavailable' =
    m?.lifecycle ?? 'none';
  let terms: Allowance[] = [];
  if (m && now && m.lifecycle === 'active') {
    if (m.endDate && utc(m.endDate) <= now.toISOString()) status = 'expired';
    else if (
      !m.isActive ||
      !m.endDate ||
      utc(m.startDate) > now.toISOString() ||
      !grant ||
      utc(grant.startsAt) < utc(m.startDate) ||
      utc(grant.endsAt) > utc(m.endDate)
    )
      status = 'unavailable';
    else {
      try {
        terms = allowances(grant.terms);
        if (new Set(terms.map((t) => t.serviceId)).size !== terms.length)
          status = 'unavailable';
      } catch {
        status = 'unavailable';
      }
    }
  }
  const active = status === 'active';
  const year =
    m && now
      ? annualStart(new Date(utc(m.startDate)), now).toISOString()
      : null;
  const quotas = Object.values(serviceCodes).map((code) => {
    const unit = code === 'CALL_REQUEST' ? 'minutes' : 'requests';
    const base = { code, unit };
    const unavailable = { ...base, state: 'unavailable' };
    if (!active || !grant || !year) return unavailable;
    const term = terms.find((t) => t.code === code);
    const matches = windows.filter(
      (w) => w.current && (w.code === code || w.serviceId === term?.serviceId),
    );
    if (!term)
      return matches.length ? unavailable : { ...base, state: 'excluded' };
    const w = matches[0];
    if (
      matches.length !== 1 ||
      w.serviceId !== term.serviceId ||
      w.code !== code ||
      w.monthly !== term.monthly ||
      w.annual !== term.annual ||
      utc(w.startsAt) < utc(grant.startsAt) ||
      utc(w.endsAt) > utc(grant.endsAt)
    )
      return unavailable;
    const annualUsed = windows
      .filter(
        (row) => row.serviceId === w.serviceId && utc(row.startsAt) >= year,
      )
      .reduce((sum, row) => sum + row.used + (row.reserved ?? 0), 0);
    const reserved = w.reserved ?? 0;
    const limit = effectiveLimit({ ...w, used: w.used + reserved }, annualUsed);
    const remaining =
      limit === null ? null : Math.max(0, limit - w.used - reserved);
    return {
      ...base,
      state:
        remaining === null
          ? 'unlimited'
          : remaining === 0
            ? 'exhausted'
            : 'finite',
      limit,
      remaining,
      used: w.used,
      ...(reserved ? { reserved } : {}),
      startsAt: utc(w.startsAt),
      endsAt: utc(w.endsAt),
    };
  });
  const tier = active ? grant : recent;
  return {
    membership: {
      status,
      tier: tier?.tierName ?? null,
      cycle: tier?.billingCycle ?? null,
      startDate:
        m && m.lifecycle !== 'pending_payment' ? utc(m.startDate) : null,
      endDate: m?.endDate ? utc(m.endDate) : null,
      autoRenew: m?.autoRenew ?? false,
      purchase: recent?.state ?? null,
      included: active
        ? quotas.filter((q) => 'used' in q).map((q) => q.code)
        : [],
    },
    quotas: { status, items: quotas },
  };
}
