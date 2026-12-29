// Minor units cross API boundaries as decimal strings. No implicit FX or rounding of inputs.
export const currencies = ['EGP', 'SAR', 'USD', 'EUR'] as const;
export function currencyCode(code: string) {
  if (!currencies.some((x) => x === code))
    throw new RangeError('Unsupported currency');
  return code;
}
export const maxMinor = 9223372036854775807n;
export function units(value: string | number): bigint {
  if (typeof value !== 'string' && typeof value !== 'number')
    throw new RangeError('Invalid amount');
  const s = String(value);
  if (!/^(0|[1-9]\d{0,16})(\.\d{1,2})?$/.test(s))
    throw new RangeError('Exact amount required');
  const [whole, fraction = ''] = s.split('.');
  const n = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'));
  if (n > maxMinor || (typeof value === 'number' && n > compatibilityLimit))
    throw new RangeError('Amount outside supported range');
  return n;
}
// Conservative limit until all readers have retired the double precision compatibility columns.
export const compatibilityLimit = 4503599627370495n;
export function formatUnits(n: bigint): string {
  if (n < 0n) return '-' + formatUnits(-n);
  return String(n / 100n) + '.' + String(n % 100n).padStart(2, '0');
}
export function major(n: bigint): number {
  if (n < 0n) return -major(-n);
  if (n > compatibilityLimit) throw new RangeError('Use exact minor units');
  const value = Number(formatUnits(n));
  if (units(value) !== n) throw new RangeError('Inexact legacy amount');
  return value;
}
export function roundRatio(n: bigint, d: bigint): bigint {
  if (d <= 0n) throw new RangeError('Positive denominator required');
  return n < 0n ? -roundRatio(-n, d) : (n + d / 2n) / d;
}
export function discount(base: bigint, percent: number): bigint {
  const rate = units(percent);
  if (rate > 10000n || base < 0n) throw new RangeError('Invalid discount');
  return roundRatio(base * rate, 10000n);
}
export function allocate(total: bigint, count: number) {
  if (total < 0n || !Number.isSafeInteger(count) || count < 1 || count > 10000)
    throw new RangeError('Invalid allocation');
  const d = BigInt(count);
  return Array.from(
    { length: count },
    (_, i) => total / d + (BigInt(i) < total % d ? 1n : 0n),
  );
}
export function sameCurrency(values: readonly string[]) {
  if (!values.length || new Set(values).size !== 1)
    throw new RangeError('One currency required');
  return currencyCode(values[0]);
}
export function exactSum(values: readonly number[]) {
  return major(values.reduce((sum, x) => sum + units(x), 0n));
}
export function majorChecked(value: bigint | null) {
  if (typeof value !== 'bigint')
    throw new RangeError('Amount requires reconciliation');
  return major(value);
}
export function compatibilityAmount(n: bigint) {
  return n > compatibilityLimit || n < -compatibilityLimit ? null : major(n);
}
