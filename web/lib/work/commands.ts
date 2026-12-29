import { z } from 'zod';
import { kinds } from '../portal/access';
import { meetingLink } from '../portal/records';
import { tasks } from './access';

const future = z.iso
  .datetime({ local: true, precision: -1 })
  .refine((s) => s.length === 16)
  .transform((s) => s + ':00.000Z')
  .refine((s) => Date.parse(s) > Date.now());
export const slot = z.strictObject({
  scheduledAt: future,
  durationMinutes: z
    .string()
    .regex(/^\d{2,3}$/)
    .transform(Number)
    .pipe(z.number().int().min(15).max(120)),
});
const link = z
  .string()
  .trim()
  .max(2048)
  .refine((v) => !!meetingLink(v));
const quote = z
  .strictObject({
    amount: z
      .string()
      .regex(/^\d{1,12}(\.\d{1,2})?$/)
      .transform(Number)
      .pipe(z.number().min(0.01).max(999999999999)),
    currency: z.enum(['SAR', 'USD', 'EUR']),
    validUntil: future,
    notes: z.string().trim().max(3000),
  })
  .transform(({ notes, ...rest }) =>
    notes ? { ...rest, quoteDetails: { notes } } : rest,
  );
export const command = z.strictObject({
  kind: z.enum(kinds),
  id: z.uuid(),
  revision: z.string().min(1).max(200),
  task: z.enum(tasks),
  confirm: z.literal('yes'),
  fields: z.record(z.string(), z.string()),
});
export type Command = z.infer<typeof command>;
export function payload({ task, fields }: Command) {
  switch (task) {
    case 'messages':
      return z
        .strictObject({ message: z.string().trim().min(1).max(2000) })
        .safeParse(fields);
    case 'send-quote':
      return quote.safeParse(fields);
    case 'schedule':
      return slot
        .extend({ callLink: z.union([z.literal(''), link]) })
        .transform(({ callLink, ...rest }) => ({
          ...rest,
          ...(callLink ? meetingLink(callLink) : {}),
        }))
        .safeParse(fields);
    case 'reschedule':
      return slot
        .extend({ reason: z.string().trim().max(500) })
        .transform(({ reason, ...rest }) =>
          reason ? { ...rest, reason } : rest,
        )
        .safeParse(fields);
    case 'call-link':
      return z
        .strictObject({ callLink: link })
        .transform((v) => meetingLink(v.callLink)!)
        .safeParse(fields);
    default:
      return z.strictObject({}).safeParse(fields);
  }
}
