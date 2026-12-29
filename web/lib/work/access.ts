import { available, kinds, type Kind } from '../portal/access';
import type { Matter } from '../portal/records';

const read = {
  consultations: 'consultation:read',
  opinions: 'opinion:read',
  litigation: 'case:read',
  calls: 'call:read',
};
export const routes = {
  consultations: 'consultations',
  opinions: 'opinions',
  litigation: 'cases',
  calls: 'calls',
};
const actions = {
  'in-progress': ['consultations', 'consultation:update', 'in_progress'],
  messages: ['consultations', 'consultation:send-message', ''],
  complete: ['consultations', 'consultation:complete', 'completed'],
  'start-research': ['opinions', 'opinion:update', 'research_phase'],
  'start-drafting': ['opinions', 'opinion:update', 'drafting'],
  'submit-for-review': ['opinions', 'opinion:update', 'internal_review'],
  'send-quote': ['litigation', 'case:update', 'quote_sent'],
  schedule: ['calls', 'call:schedule', 'scheduled'],
  reschedule: ['calls', 'call:schedule', 'rescheduled'],
  'call-link': ['calls', 'call:schedule', ''],
  start: ['calls', 'call:conduct', 'in_progress'],
  end: ['calls', 'call:conduct', 'completed'],
  'no-show': ['calls', 'call:conduct', 'no_show'],
} as const;
export type Task = keyof typeof actions;
export const tasks = Object.keys(actions) as Task[];
export const expected = (task: Task, prior: string) =>
  task === 'start-drafting' && prior === 'revision_requested'
    ? 'revising'
    : actions[task][2] || prior;
export const readable = (grants: string[], kind: Kind) =>
  grants.includes(read[kind]);
export function professionalGrants(roles: unknown, permissions: unknown) {
  const signed = available(roles).map((r) =>
      r.trim().toLowerCase().replaceAll('_', ' '),
    ),
    grants = available(permissions);
  const provider = signed.includes('provider');
  if (!provider && !signed.includes('lawyer')) return [];
  return [
    ...new Set(
      kinds.flatMap((k) => {
        if ((k === 'consultations' && !provider) || !readable(grants, k))
          return [];
        // These roles cause Nest to prefer broad staff scope on read or mutation.
        if (
          signed.includes('admin') ||
          (k === 'calls' && signed.includes('system admin')) ||
          (['litigation', 'calls'].includes(k) && signed.includes('platform'))
        )
          return [];
        return [
          read[k],
          ...tasks
            .filter((t) => actions[t][0] === k)
            .map((t) => actions[t][1])
            .filter((p) => grants.includes(p)),
        ];
      }),
    ),
  ];
}
export function revision(r: Matter) {
  return [
    r.updatedAt,
    r.status,
    r.quoteVersion,
    r.draftVersion,
    r.scheduledAt,
  ].join('|');
}
export function choices(
  k: Kind,
  r: Matter,
  grants: string[],
  now = Date.now(),
) {
  if (!readable(grants, k) || !r.updatedAt) return [];
  const s = r.status,
    list: Task[] = [];
  if (k === 'consultations') {
    if (['assigned', 'awaiting_info'].includes(s)) list.push('in-progress');
    if (['assigned', 'in_progress', 'awaiting_info', 'responded'].includes(s))
      list.push('messages');
    if (['assigned', 'in_progress', 'responded'].includes(s))
      list.push('complete');
  }
  if (k === 'opinions') {
    if (s === 'assigned') list.push('start-research');
    if (s === 'research_phase' || s === 'revision_requested')
      list.push('start-drafting');
    if (s === 'drafting' || s === 'revising') list.push('submit-for-review');
  }
  if (
    k === 'litigation' &&
    ['pending', 'assigned', 'quote_sent'].includes(s) &&
    r.paymentStatus === 'pending' &&
    r.quoteVersion != null &&
    !r.quoteAcceptedAt
  )
    list.push('send-quote');
  if (k === 'calls') {
    if (s === 'assigned') list.push('schedule');
    if (s === 'no_show') list.push('reschedule');
    if (
      ['scheduled', 'rescheduled'].includes(s) &&
      r.scheduledAt &&
      r.scheduledDuration
    ) {
      const start = Date.parse(r.scheduledAt);
      if (now >= start - 900000 && now < start + r.scheduledDuration * 60000)
        list.push('start');
      list.push('call-link', 'reschedule');
      if (now >= start) list.push('no-show');
    }
    if (s === 'in_progress' && r.callStartedAt) list.push('end');
  }
  return list.filter((t) => grants.includes(actions[t][1]));
}
