import {
  annualStart,
  boundary,
  coverage,
  allowances,
} from './membership-period';
import { MembershipEntitlementPolicy as Policy } from './membership-entitlement.policy';
import type { Membership } from '@prisma/client';

const at = (date: string) => new Date(date + 'T13:15:00.000Z');
const m = {
  lifecycle: 'active',
  isActive: true,
  startDate: at('2024-01-31'),
  endDate: at('2024-02-29'),
} as Membership;
describe('FIN-02 calendar and eligibility', () => {
  it.each([
    ['2024-01-31', '2024-02-29'],
    ['2025-01-31', '2025-02-28'],
    ['2025-12-31', '2026-01-31'],
  ])('clamps %s without local time drift', (start, end) => {
    expect(boundary(at(start), 1)).toEqual(at(end));
  });
  it('preserves the anchor when renewing early', () => {
    const period = coverage(m, 'renew', 'monthly', at('2024-02-12'));
    expect(period.startsAt).toEqual(m.endDate);
    expect(period.endsAt).toEqual(at('2024-03-31'));
  });
  it('starts expired and reactivated plans at the new grant', () => {
    for (const action of ['renew', 'reactivate'] as const) {
      expect(coverage(m, action, 'monthly', at('2026-04-01')).endsAt).toEqual(
        at('2026-05-01'),
      );
    }
  });
  it.each([
    ['monthly', 1],
    ['quarterly', 3],
    ['yearly', 12],
  ] as const)('allocates adjacent monthly windows for %s', (cycle, count) => {
    const period = coverage(m, 'activate', cycle, m.startDate);
    expect(period.windows).toHaveLength(count);
    period.windows.forEach((w, i) =>
      expect(w.startsAt).toEqual(
        i ? period.windows[i - 1].endsAt : m.startDate,
      ),
    );
    expect(period.windows.at(-1)?.endsAt).toEqual(period.endsAt);
  });
  it('uses half-open anniversary years', () => {
    expect(annualStart(at('2024-02-29'), at('2025-02-27'))).toEqual(
      at('2024-02-29'),
    );
    expect(annualStart(at('2024-02-29'), at('2025-02-28'))).toEqual(
      at('2025-02-28'),
    );
  });
  it('does not stack free time or confuse expired and cancelled plans', () => {
    expect(() =>
      Policy.operation(m, 'renew', 'free', at('2024-02-01')),
    ).toThrow();
    expect(() =>
      Policy.operation(m, 'renew', 'free', m.endDate!),
    ).not.toThrow();
    expect(() =>
      Policy.operation(m, 'reactivate', 'paid', m.endDate!),
    ).toThrow();
  });
  it('rejects malformed limits instead of granting unlimited units', () => {
    for (const monthly of [undefined, -1, 0.5, '1'])
      expect(() =>
        allowances([
          { serviceId: 's', code: 'CALL_REQUEST', monthly, annual: null },
        ] as never),
      ).toThrow();
  });
});
