import {
  major,
  units,
  formatUnits,
  allocate,
  discount,
  roundRatio,
  sameCurrency,
} from './amount';
import { Money, CurrencyEnum } from '../billing/value-objects/money.vo';
import { minor } from './gateway';
import { GenerateServiceUsageInvoiceUseCase } from '../../application/billing/use-cases/service-usage-billing.use-cases';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { CreateWalletTopupDto } from '../../application/billing/dto/transaction-log.dto';

describe('FIN-05 exact amounts', () => {
  it('preserves piasters through addition, conversion and serialization', () => {
    const sum = Money.fromAmount(0.1).add(Money.fromAmount(0.2));
    expect(sum.equals(Money.fromAmount(0.3))).toBe(true);
    expect(minor(sum.amount, 'EGP')).toBe(30n);
    expect(JSON.parse(JSON.stringify(sum))).toEqual({
      amount: 0.3,
      currency: 'EGP',
      amountMinor: '30',
    });
    expect(() => sum.add(Money.fromAmount(0.3, CurrencyEnum.SAR))).toThrow();
    expect(() => sameCurrency(['EGP', 'USD'])).toThrow();
  });
  it.each([
    '1.005',
    '1.000',
    '1e2',
    '0x10',
    ' 1',
    '-1',
    '1,000',
    '92233720368547758.08',
    NaN,
    Infinity,
    -1,
    1.005,
  ])('rejects invalid amount %s', (value) => {
    expect(() => units(value)).toThrow();
    const dto = plainToInstance(
      CreateWalletTopupDto,
      { amount: value, paymentMethodId: 'demo' },
      { enableImplicitConversion: true },
    );
    expect(validateSync(dto).length).toBeGreaterThan(0);
  });
  it('rounds calculated values half-up and distributes each piaster once', () => {
    expect(Money.fromAmount(10.05).percentage(10).amountMinor).toBe(101n);
    expect(discount(1005n, 1000 / 100)).toBe(101n);
    expect(roundRatio(-5n, 2n)).toBe(-3n);
    expect(allocate(100n, 3)).toEqual([34n, 33n, 33n]);
    expect(() => discount(100n, 100.01)).toThrow();
  });
  it('preserves full signed bigint range on the string path', () => {
    const v = '92233720368547758.07';
    expect(formatUnits(units(v))).toBe(v);
    expect(() => major(units(v))).toThrow();
  });
  it('rejects a mixed usage invoice before any write and preserves a single currency', async () => {
    const rows = [
      { chargedAmount: 0.1, currency: 'EGP' },
      { chargedAmount: 0.2, currency: 'SAR' },
    ];
    const create = jest.fn((invoice: unknown) => invoice);
    const tx = {
      lockSource: async () => true,
      invoices: { create },
      usage: { getUnbilledUsage: async () => rows, markAsBilled: jest.fn() },
    };
    const issuer = new GenerateServiceUsageInvoiceUseCase({
      requireUsageIssuer() {},
      write: (_a: unknown, _b: unknown, work: (t: typeof tx) => unknown) =>
        work(tx),
    } as never);
    const run = () =>
      issuer.execute({} as never, {
        membershipId: 'm',
        userId: 'u',
        dueDate: new Date(Date.now() + 86400000),
      });
    await expect(run()).rejects.toThrow('Separate usage');
    expect(create).not.toHaveBeenCalled();
    rows[1].currency = 'EGP';
    const result = await run();
    expect(result?.amount.amountMinor).toEqual(30n);
    expect(result?.amount.currency).toEqual('EGP');
  });
});
