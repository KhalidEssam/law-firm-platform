import { benefits, type Snapshot } from './customer-benefits';

function snapshot(): Snapshot {
  const term = { serviceId: 'a', code: 'CONSULTATION', monthly: 5, annual: 10 };
  const period = {
    startsAt: '2026-02-28T12:00:00',
    endsAt: '2026-03-31T12:00:00',
  };
  return {
    plan: {
      lifecycle: 'active',
      isActive: true,
      startDate: '2025-01-31T12:00:00',
      endDate: period.endsAt,
      ts: '2026-03-01T12:00:00',
      autoRenew: false,
    },
    recent: null,
    grants: [
      {
        ...period,
        terms: [term],
        tierName: 'Personal',
        billingCycle: 'monthly',
      },
    ],
    windows: [
      { ...period, ...term, current: true, used: 1 },
      {
        ...term,
        current: false,
        used: 8,
        startsAt: '2026-01-31T12:00:00',
        endsAt: period.startsAt,
      },
      {
        ...term,
        current: false,
        used: 20,
        startsAt: '2025-12-31T12:00:00',
        endsAt: '2026-01-31T12:00:00',
      },
    ],
  };
}
describe('7I-B recorded benefits', () => {
  it('uses the annual anniversary and monthly window, without mutating usage or exposing service IDs', () => {
    const data = snapshot();
    const view = benefits(data);
    expect(data).toEqual(snapshot());
    expect(view.quotas.items[0]).toMatchObject({
      state: 'finite',
      used: 1,
      remaining: 1,
      limit: 2,
      endsAt: '2026-03-31T12:00:00.000Z',
    });
    expect(view.quotas.items[1]).toMatchObject({ state: 'excluded' });
    expect(view.membership.included).toEqual(['CONSULTATION']);
    expect(JSON.stringify(view)).not.toMatch(/serviceId|terms|windows/);
  });
  it('counts outstanding reservations against both annual and monthly balances', () => {
    const data = snapshot();
    data.windows[0].reserved = 1;
    expect(benefits(data).quotas.items[0]).toMatchObject({
      remaining: 0,
      used: 1,
      reserved: 1,
      state: 'exhausted',
    });
  });
  it('distinguishes exhausted and unlimited', () => {
    const data = snapshot();
    data.windows[0].used = 2;
    expect(benefits(data).quotas.items[0]).toMatchObject({
      remaining: 0,
      state: 'exhausted',
    });
    const w = data.windows[0];
    w.monthly = null;
    w.annual = null;
    data.grants[0].terms = [{ ...w }];
    expect(benefits(data).quotas.items[0]).toMatchObject({
      state: 'unlimited',
      remaining: null,
      limit: null,
    });
  });
  it.each([
    'paused',
    'expired',
    'revoked',
    'legacy',
    'cancelled',
    'pending_payment',
  ] as const)('hides balances for %s', (lifecycle) => {
    const data = snapshot();
    data.plan!.lifecycle = lifecycle;
    expect(
      benefits(data).quotas.items.every(
        (q) => q.state === 'unavailable' && !('used' in q),
      ),
    ).toBe(true);
  });
  it('rejects absent, overlapping, revoked and malformed coverage', () => {
    const data = snapshot();
    expect(
      benefits({ ...data, plan: null, recent: null }).membership.status,
    ).toBe('none');
    expect(benefits({ ...data, grants: [] }).membership.status).toBe(
      'unavailable',
    );
    expect(
      benefits({ ...data, grants: [...data.grants, ...data.grants] }).membership
        .status,
    ).toBe('unavailable');
    data.grants[0].terms = {};
    expect(benefits(data).membership.status).toBe('unavailable');
    data.plan!.ts = data.plan!.endDate!;
    expect(benefits(data).membership.status).toBe('expired');
  });
  it('never treats missing, ambiguous or mismatched allocations as zero', () => {
    const data = snapshot();
    for (const windows of [
      [],
      [...data.windows, ...data.windows],
      [{ ...data.windows[0], monthly: 6 }],
    ]) {
      expect(benefits({ ...data, windows }).quotas.items[0]).toEqual({
        code: 'CONSULTATION',
        state: 'unavailable',
        unit: 'requests',
      });
    }
  });
});
