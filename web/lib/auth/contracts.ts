import { z } from 'zod';
export const genders = [
  'male',
  'female',
  'other',
  'prefer_not_to_say',
] as const;
export const ages = [
  '18-24',
  '25-34',
  '35-44',
  '45-54',
  '55-64',
  '65+',
] as const;
export const sectors = [
  'public',
  'private',
  'self_employed',
  'unemployed',
  'student',
  'retired',
] as const;
const text = z.string().trim();
export const fields = z
  .strictObject({
    fullName: text.min(1).max(100),
    city: text.min(2),
    profession: text.min(2),
    nationality: text.min(2),
    biography: text.min(10).max(500),
    gender: z.enum(genders),
    ageGroup: z.enum(ages),
    employmentSector: z.enum(sectors),
    photo: z
      .url({ protocol: /^https$/ })
      .refine((url) => {
        const parsed = URL.parse(url);
        return !!parsed && !parsed.username && !parsed.password;
      }),
  })
  .partial();
export const changes = fields.refine((data) => Object.keys(data).length > 0);
export const user = z.object({
  id: z.string().min(1),
  email: z.string().min(1),
  username: z.string(),
  emailVerified: z.boolean(),
  mobileVerified: z.boolean(),
  ...(Object.fromEntries(
    Object.keys(fields.shape).map((key) => [key, z.string().nullish()]),
  ) as Record<
    keyof typeof fields.shape,
    z.ZodOptional<z.ZodNullable<z.ZodString>>
  >),
});
export type Profile = z.infer<typeof user>;
export const phoneNumber = text
  .transform((s) => s.replace(/[ ()-]/g, ''))
  .pipe(z.string().regex(/^\+[1-9]\d{9,14}$/));
export const otpCode = z.string().regex(/^\d{6}$/);
export const challenge = z.object({
  phone: phoneNumber,
  expires: z.number(),
  resend: z.number(),
});
