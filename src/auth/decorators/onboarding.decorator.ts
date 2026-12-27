import { Reflector } from '@nestjs/core';

// Both modes still require a verified JWT and the endpoint's roles/permissions.
export const Onboarding = Reflector.createDecorator<
  'first-login' | 'pending'
>();
