import { ConflictException } from '@nestjs/common';
import type {
  BillingCycle,
  Membership,
  PurchaseOperation,
  Prisma,
} from '@prisma/client';

const months = { monthly: 1, quarterly: 3, yearly: 12 };

// Always use the original UTC day. Jan 31 -> Feb 28 -> Mar 31.
export function boundary(
  start: Date,
  offset: number,
  day = start.getUTCDate(),
) {
  const d = new Date(start);
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + offset + 1, 0);
  d.setUTCDate(Math.min(day, d.getUTCDate()));
  return d;
}
export function coverage(
  m: Membership,
  operation: PurchaseOperation,
  cycle: BillingCycle,
  now: Date,
) {
  const early =
    operation === 'renew' &&
    m.lifecycle === 'active' &&
    m.endDate &&
    m.endDate > now;
  const startsAt = early ? m.endDate! : now;
  const anchorDay = early ? m.startDate.getUTCDate() : startsAt.getUTCDate();
  const windows = Array.from({ length: months[cycle] }, (_, i) => ({
    startsAt: boundary(startsAt, i, anchorDay),
    endsAt: boundary(startsAt, i + 1, anchorDay),
  }));
  return {
    startsAt,
    anchorDay,
    endsAt: windows[windows.length - 1].endsAt,
    windows,
    startDate: early ? m.startDate : now,
  };
}
export function annualStart(origin: Date, now: Date) {
  const years = now.getUTCFullYear() - origin.getUTCFullYear();
  return boundary(
    origin,
    12 * (boundary(origin, 12 * years) > now ? years - 1 : years),
  );
}
export type Allowance = {
  serviceId: string;
  code: string;
  monthly: number | null;
  annual: number | null;
};
export function allowances(value: Prisma.JsonValue): Allowance[] {
  if (!Array.isArray(value))
    throw new ConflictException('Missing benefit snapshot');
  const seen = new Set<string>();
  return value.map((item) => {
    if (!item || typeof item !== 'object' || Array.isArray(item))
      throw new ConflictException('Invalid benefit');
    const { serviceId, code, monthly, annual } = item;
    const valid = (v: unknown): v is number | null =>
      v === null ||
      (typeof v === 'number' && Number.isSafeInteger(v) && v >= 0);
    if (
      typeof serviceId !== 'string' ||
      !serviceId ||
      typeof code !== 'string' ||
      !code ||
      seen.has(code) ||
      !valid(monthly) ||
      !valid(annual)
    )
      throw new ConflictException('Invalid benefit');
    seen.add(code);
    return { serviceId, code, monthly, annual };
  });
}
