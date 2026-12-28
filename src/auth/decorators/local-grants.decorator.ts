import { Reflector } from '@nestjs/core';
// Resource controllers require a current local grant even for pre-link sessions.
export const LocalGrants = Reflector.createDecorator<boolean>();
