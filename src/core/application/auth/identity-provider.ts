import type { AuthProvider } from '@prisma/client';

const providers = new Map<string, AuthProvider>([
  ['auth0', 'auth0'],
  ['apple', 'apple'],
  ['google-oauth2', 'google_oauth2'],
  ['windowslive', 'microsoft'],
  ['microsoft', 'microsoft'],
  ['github', 'github'],
  ['linkedin', 'linkedin'],
  ['email', 'email'],
  ['sms', 'phone'],
  ['twitter', 'twitter'],
  ['facebook', 'facebook'],
]);
export function providerForSubject(subject: string) {
  const match = /^([^|\s]+)\|(\S+)$/.exec(subject);
  return match ? providers.get(match[1]) : undefined;
}
