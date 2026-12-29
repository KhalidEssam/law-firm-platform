import { z } from 'zod';

const count = z.int().nonnegative();
const id = z.int().positive();
export const plan = z.object({
  id,
  name: z.string().trim().min(1),
  nameAr: z.string().optional(),
  description: z.string().optional(),
  descriptionAr: z.string().optional(),
  price: z.number().nonnegative(),
  priceMinor: z.string().regex(/^(0|[1-9]\d{0,18})$/),
  currency: z.string().regex(/^[A-Z]{3}$/),
  billingCycle: z.enum(['monthly', 'quarterly', 'yearly']),
  quota: z
    .object({
      consultationsPerMonth: count,
      opinionsPerMonth: count,
      servicesPerMonth: count,
      casesPerMonth: count,
      callMinutesPerMonth: count,
    })
    .partial(),
  benefits: z.array(z.string()),
  isActive: z.boolean(),
});
const limits = z.object({
  quotaPerMonth: count.nullable(),
  quotaPerYear: count.nullable(),
  rolloverUnused: z.boolean(),
});
export const service = limits.extend({
  serviceId: z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/),
  discountPercent: z.number().min(0).max(100),
});
const allowance = limits.extend({ isUnlimited: z.boolean() });
export type Tier = z.infer<typeof plan>;
export type Result<T> = { ok: true; data: T } | { ok: false; status: number };
export function tierId(raw: string) {
  const n = Number(raw);
  return /^[1-9]\d*$/.test(raw) && Number.isSafeInteger(n) && n <= 2147483647
    ? n
    : null;
}
export function formatPrice(tier: Tier, lang: 'en' | 'ar') {
  const minor = BigInt(tier.priceMinor);
  const locale = lang === 'ar' ? 'ar-EG' : 'en';
  const fraction = new Intl.NumberFormat(locale, {
    minimumIntegerDigits: 2,
  }).format(minor % 100n);
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currencyDisplay: 'code',
    currency: tier.currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })
    .formatToParts(minor / 100n)
    .map((part) => (part.type === 'fraction' ? fraction : part.value))
    .join('');
}
export function catalog(origin: string, request: typeof fetch = fetch) {
  async function read<T>(
    path: string,
    schema: z.ZodType<T>,
  ): Promise<Result<T>> {
    try {
      const url = new URL(origin);
      if (
        url.username ||
        url.password ||
        url.pathname !== '/' ||
        url.search ||
        url.hash ||
        (url.protocol !== 'https:' &&
          !(
            url.protocol === 'http:' &&
            ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
          ))
      )
        return { ok: false, status: 503 };
      const response = await request(url.origin + path, {
        cache: 'no-store',
        redirect: 'manual',
        signal: AbortSignal.timeout(5000),
        headers: { Accept: 'application/json' },
      });
      if (response.status >= 300 && response.status < 400)
        return { ok: false, status: 502 };
      if (!response.ok) return { ok: false, status: response.status };
      const parsed = schema.safeParse(await response.json());
      return parsed.success
        ? { ok: true, data: parsed.data }
        : { ok: false, status: 502 };
    } catch {
      return { ok: false, status: 503 };
    }
  }
  return {
    specializations: () =>
      read(
        '/specializations/active',
        z.object({
          data: z.array(
            z.object({
              id: z.string().min(1),
              name: z.string().trim().min(1),
              nameAr: z.string().trim().min(1),
              description: z.string().nullish(),
              descriptionAr: z.string().nullish(),
            }),
          ),
          total: count,
        }),
      ),
    list: () =>
      read(
        '/memberships/tiers',
        z
          .object({ tiers: z.array(plan) })
          .transform(({ tiers }) => tiers.filter((t) => t.isActive)),
      ),
    async detail(n: number): Promise<Result<Tier>> {
      const result = await read(
        '/memberships/tiers/' + n,
        z.object({ tier: plan }).transform(({ tier }) => tier),
      );
      if (result.ok && (!result.data.isActive || result.data.id !== n))
        return { ok: false, status: 404 };
      return result;
    },
    services: (n: number) =>
      read(
        '/memberships/tiers/' + n + '/services',
        z
          .object({ tierServices: z.array(service) })
          .transform((r) => r.tierServices),
      ),
    quota: (n: number, item: z.infer<typeof service>) =>
      read(
        '/memberships/tiers/' +
          n +
          '/services/' +
          encodeURIComponent(item.serviceId) +
          '/quota',
        z.object({ quota: allowance.nullable() }).transform((r) => r.quota),
      ),
  };
}
