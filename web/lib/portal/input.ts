import { z } from 'zod';
import { fields } from './fields';
import type { Kind, Operation } from './access';
import type { Matter } from './records';

// Only explicitly listed fields are accepted. Nested owner and assignment data never come from the form.
export function payload(
  kind: Kind,
  op: Operation,
  input: unknown,
  current?: Matter,
): { error: string } | { body?: object } {
  const shape: Record<string, z.ZodType> = {};
  for (const f of fields(kind, op)) {
    let rule: z.ZodType = z
      .string()
      .trim()
      .min(f.min ?? 1)
      .max(f.max ?? 200);
    if (f.choices) rule = z.enum(f.choices);
    if (f.type === 'checkbox') rule = z.literal('on');
    if (f.type === 'date')
      rule = z.iso
        .date()
        .refine((d) => d >= new Date().toISOString().slice(0, 10));
    if (f.type === 'time') rule = z.iso.time({ precision: -1 });
    if (f.type === 'datetime-local')
      rule = z.iso
        .datetime({ local: true, precision: -1 })
        .refine((d) => Date.parse(d + 'Z') > Date.now())
        .transform((d) => new Date(d + 'Z').toISOString());
    if (f.type === 'number')
      rule = z
        .string()
        .regex(/^\d+$/)
        .transform(Number)
        .pipe(z.number().int().min(f.min!).max(f.max!));
    shape[f.name] = f.optional
      ? z.union([rule, z.literal('').transform(() => undefined)]).optional()
      : rule;
  }
  if (op === 'accept')
    shape.quoteVersion = z.literal(String(current?.quoteVersion));
  const result = z.strictObject(shape).safeParse(input);
  if (!result.success)
    return { error: String(result.error.issues[0].path[0] ?? 'form') };
  const data: Record<string, unknown> = { ...result.data };
  delete data.confirm;
  if (op === 'submit') return {};
  if (op === 'accept') return { body: { quoteVersion: current?.quoteVersion } };
  if (op === 'rate') data.rating = Number(data.rating);
  if (kind === 'opinions' && (op === 'create' || op === 'edit')) {
    const { country, ...other } = data;
    return {
      body: { ...other, jurisdiction: { ...current?.jurisdiction, country } },
    };
  }
  if (kind === 'litigation' && op === 'create') {
    const {
      plaintiff,
      plaintiffType,
      defendant,
      defendantType,
      courtFileNumber,
      ...other
    } = data;
    if (Boolean(plaintiff) !== Boolean(plaintiffType))
      return { error: plaintiff ? 'plaintiffType' : 'plaintiff' };
    if (Boolean(defendant) !== Boolean(defendantType))
      return { error: defendant ? 'defendantType' : 'defendant' };
    return {
      body: {
        ...other,
        caseDetails:
          plaintiff || defendant || courtFileNumber
            ? {
                courtFileNumber,
                plaintiff: plaintiff
                  ? { name: plaintiff, type: plaintiffType }
                  : undefined,
                defendant: defendant
                  ? { name: defendant, type: defendantType }
                  : undefined,
              }
            : undefined,
      },
    };
  }
  return { body: data };
}
