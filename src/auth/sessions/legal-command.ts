import { BadRequestException } from '@nestjs/common';
import { ConsultationType } from '../../core/domain/consultation/value-objects/consultation-request-domain';
import { CaseTypeEnum } from '../../core/domain/litigation-case/value-objects/litigation-case.vo';
import { OpinionType } from '../../core/domain/legal-opinion/value-objects/opinion-type.vo';

export const legalRules = {
  consult: ['consultation:create', 'consultations'],
  draft: ['opinion:create', 'opinions'],
  revise: ['opinion:update', 'opinions'],
  submit: ['opinion:update', 'opinions'],
  litigation: ['case:create', 'cases'],
  call: ['call:create', 'calls'],
} as const;
export type LegalAction = keyof typeof legalRules;
export const isLegal = (op: string): op is LegalAction =>
  Object.hasOwn(legalRules, op);
const opinion = [
  'opinionType',
  'subject',
  'legalQuestion',
  'country',
  'backgroundContext',
  'relevantFacts',
];
const contracts: Record<LegalAction, string[]> = {
  consult: ['consultationType', 'subject', 'description', 'confirm'],
  draft: opinion,
  revise: ['version', ...opinion],
  submit: ['version'],
  litigation: ['caseType', 'title', 'description'],
  call: ['purpose', 'confirm'],
};
const ranges: Record<string, [number, number]> = {
  country: [2, 80],
  title: [10, 200],
  subject: [10, 200],
  description: [50, 1500],
  legalQuestion: [50, 500],
  purpose: [10, 1000],
  backgroundContext: [100, 700],
  relevantFacts: [100, 700],
};
const kinds: Record<string, string[]> = {
  consultationType: Object.values(ConsultationType),
  caseType: Object.values(CaseTypeEnum),
  opinionType: Object.values(OpinionType),
  confirm: ['yes'],
};
function invalid(): never {
  throw new BadRequestException('Invalid legal request');
}
export function legalFields(op: LegalAction, input: Record<string, string>) {
  const fields = contracts[op];
  if (Object.keys(input).some((k) => k !== 'key' && !fields.includes(k)))
    invalid();
  const data: Record<string, string> = {};
  for (const name of fields) {
    if (typeof input[name] !== 'string') invalid();
    const value = input[name].trim();
    const bounds = ranges[name];
    if (
      value.includes('\0') ||
      (bounds && (value.length < bounds[0] || value.length > bounds[1])) ||
      (kinds[name] && !kinds[name].includes(value)) ||
      (name === 'version' && !/^[1-9]\d{0,8}$/.test(value))
    )
      invalid();
    data[name] = value;
  }
  if (Buffer.byteLength(JSON.stringify(input)) > 7500) invalid();
  return data;
}
