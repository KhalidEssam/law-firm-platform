import { z } from 'zod';
const field = (min: number, max: number) =>
  z
    .string()
    .trim()
    .min(min)
    .max(max)
    .refine((s) => !s.includes('\0'));
const subject = field(10, 200),
  description = field(50, 1500),
  confirm = z.literal('yes');
export const opinion = z
  .object({
    subject,
    legalQuestion: field(50, 500),
    opinionType: z.enum([
      'legal_analysis',
      'contract_review',
      'compliance_opinion',
      'due_diligence',
      'litigation_risk',
      'regulatory_opinion',
      'custom',
    ]),
    country: field(2, 80),
    backgroundContext: field(100, 700),
    relevantFacts: field(100, 700),
  })
  .strict();
export const legalFields = {
  consult: z
    .object({
      subject,
      description,
      consultationType: z.enum([
        'general',
        'document_review',
        'contract_drafting',
        'legal_opinion',
        'general_inquiry',
        'contract_review',
        'legal_advice',
        'document_preparation',
        'dispute_resolution',
        'compliance',
        'other',
      ]),
      confirm,
    })
    .strict(),
  draft: opinion,
  revise: opinion,
  submit: z.object({}).strict(),
  litigation: z
    .object({
      title: subject,
      description,
      caseType: z.enum([
        'civil',
        'criminal',
        'commercial',
        'labor',
        'family',
        'administrative',
        'real_estate',
        'insurance',
        'intellectual_property',
      ]),
    })
    .strict(),
  call: z.object({ purpose: field(10, 1000), confirm }).strict(),
};
export const legalActions = [
  'consult',
  'draft',
  'revise',
  'submit',
  'litigation',
  'call',
] as const;
export type LegalAction = (typeof legalActions)[number];
export const destination = {
  consult: 'consultations',
  draft: 'opinions',
  revise: 'opinions',
  submit: 'opinions',
  litigation: 'cases',
  call: 'calls',
} as const;
const count = z.number().int().nonnegative();
export const eligibility = z
  .array(
    z
      .object({
        action: z.enum(legalActions),
        allowed: z.boolean(),
        covered: z.boolean(),
        remaining: count.nullable(),
        reserved: count,
      })
      .strict(),
  )
  .length(6)
  .refine((rows) => new Set(rows.map((r) => r.action)).size === 6);
