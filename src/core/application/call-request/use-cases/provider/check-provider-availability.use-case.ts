import { Injectable } from '@nestjs/common';
import type { AuthorizationActor } from '../../../auth/authorization-actor';
import { CallRequestAccessPolicy } from '../../call-request-access.policy';
import type { AvailabilityDto } from '../../dto';

@Injectable()
export class CheckProviderAvailabilityUseCase {
  constructor(private readonly access: CallRequestAccessPolicy) {}

  execute(actor: AuthorizationActor, id: string, input: AvailabilityDto) {
    return this.access.availability(actor, id, input);
  }
}
