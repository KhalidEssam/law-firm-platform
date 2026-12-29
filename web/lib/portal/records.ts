import { z } from 'zod';
import { allowed, statuses, type Kind, type Operation } from './access';

const str = z.string().nullish(),
  stamp = z.iso.datetime({ offset: true }),
  date = stamp.nullish(),
  num = z.number().nonnegative().nullish();
const money = z
  .object({
    amount: z.union([
      z.number().nonnegative(),
      z.string().regex(/^\d+(\.\d+)?$/),
    ]),
    currency: z.string().regex(/^[A-Z]{3}$/),
  })
  .nullish();
const party = z.object({ name: z.string(), type: z.string() }).nullish();
export const recordSchema = z.object({
  id: z.uuid(),
  status: z.string(),
  createdAt: stamp,
  updatedAt: date,
  subscriberId: str,
  clientId: str,
  requestNumber: str,
  caseNumber: str,
  opinionNumber: str,
  title: str,
  subject: str,
  description: str,
  purpose: str,
  assignedProviderId: str,
  assignedLawyerId: str,
  consultationType: str,
  caseType: str,
  opinionType: str,
  submittedAt: date,
  assignedAt: date,
  completedAt: date,
  respondedAt: date,
  slaDeadline: date,
  urgency: str,
  category: str,
  legalQuestion: str,
  backgroundContext: str,
  relevantFacts: str,
  specificIssues: str,
  jurisdiction: z
    .object({ country: z.string(), region: str, city: str, legalSystem: str })
    .nullish(),
  priority: str,
  deliveryFormat: str,
  draftVersion: num,
  finalVersion: num,
  requestedDeliveryDate: date,
  actualDeliveryDate: date,
  expectedCompletionDate: date,
  estimatedCost: money,
  finalCost: money,
  isPaid: z.boolean().nullish(),
  courtName: str,
  caseSubtype: str,
  caseDetails: z
    .object({
      plaintiff: party,
      defendant: party,
      courtFileNumber: str,
      courtName: str,
      courtLocation: str,
      filingDate: str,
      hearingDates: z.array(z.string()).nullish(),
      claimAmount: num,
      claimCurrency: str,
    })
    .nullish(),
  quoteAmount: money,
  quoteVersion: z.number().int().nonnegative().nullish(),
  quoteValidUntil: date,
  quoteIssuedAt: date,
  quoteAcceptedAt: date,
  acceptedQuoteVersion: num,
  quoteDetails: z
    .object({
      notes: str,
      baseAmount: num,
      courtFees: num,
      expertFees: num,
      administrativeFees: num,
      contingencyFee: z.boolean().nullish(),
      contingencyPercentage: num,
      breakdown: z
        .array(
          z.object({ item: z.string(), amount: z.number(), description: str }),
        )
        .nullish(),
    })
    .nullish(),
  closedAt: date,
  paymentStatus: str,
  callStartedAt: date,
  callEndedAt: date,
  preferredDate: date,
  preferredTime: str,
  callPlatform: str,
  callLink: str,
  scheduledAt: date,
  scheduledDuration: num,
  actualDuration: num,
});
export type Matter = z.infer<typeof recordSchema>;
export function reference(r: Matter) {
  return r.requestNumber || r.caseNumber || r.opinionNumber;
}
export function owned(kind: Kind, user: string, r: Matter, id?: string) {
  return (
    (!id || r.id === id) &&
    (kind === 'opinions' ? r.clientId : r.subscriberId) === user &&
    Boolean(reference(r))
  );
}
export function options(
  kind: Kind,
  r: Matter,
  grants: string[],
  now = Date.now(),
): Operation[] {
  const s = r.status;
  if (!statuses[kind].includes(s)) return [];
  const list: Operation[] = [];
  if (kind === 'consultations') {
    if (s === 'completed') {
      list.push('rate');
      const since = now - Date.parse(r.completedAt || '');
      if (since >= 0 && since <= 48 * 3600000) list.push('dispute');
    } else if (!['cancelled', 'disputed'].includes(s))
      list.push('message', 'cancel');
  } else if (kind === 'opinions') {
    if (s === 'draft') list.push('submit', 'edit');
    if (['draft', 'submitted', 'under_review', 'assigned'].includes(s))
      list.push('cancel');
  } else if (kind === 'litigation') {
    if (r.paymentStatus === 'pending') {
      if (
        s === 'quote_sent' &&
        r.quoteAmount &&
        r.quoteVersion &&
        r.quoteIssuedAt &&
        r.quoteValidUntil &&
        Date.parse(r.quoteValidUntil) > now &&
        !r.quoteAcceptedAt
      )
        list.push('accept');
      if (['pending', 'quote_sent'].includes(s)) list.push('edit');
      if (['pending', 'quote_sent', 'quote_accepted'].includes(s))
        list.push('cancel');
    } else if (r.paymentStatus === 'refunded' && s === 'quote_accepted')
      list.push('cancel');
  } else {
    if (
      r.assignedProviderId &&
      ['scheduled', 'rescheduled', 'no_show'].includes(s)
    )
      list.push('reschedule');
    if (['pending', 'assigned', 'scheduled', 'rescheduled'].includes(s))
      list.push('cancel');
  }
  return list.filter((op) => allowed(grants, kind, op));
}
export function meeting(r: Matter, now = Date.now()) {
  if (
    !r.callLink ||
    !r.scheduledAt ||
    !r.scheduledDuration ||
    !['scheduled', 'rescheduled', 'in_progress'].includes(r.status)
  )
    return;
  const start = Date.parse(r.scheduledAt),
    end = start + r.scheduledDuration * 60000;
  if (!(now >= start - 900000 && now < end)) return;
  const link = meetingLink(r.callLink);
  if (link && (!r.callPlatform || r.callPlatform === link.platform))
    return link.callLink;
}
export function meetingLink(value: string) {
  if (!URL.canParse(value)) return;
  const u = new URL(value),
    h = u.hostname;
  if (
    u.username ||
    u.password ||
    u.port ||
    u.protocol !== 'https:' ||
    u.pathname === '/'
  )
    return;
  const platform =
    h === 'meet.google.com'
      ? 'google_meet'
      : ['teams.microsoft.com', 'teams.live.com'].includes(h)
        ? 'microsoft_teams'
        : h === 'zoom.us' || h.endsWith('.zoom.us')
          ? 'zoom'
          : null;
  if (platform) return { platform, callLink: u.href };
}
