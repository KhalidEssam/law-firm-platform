import { Injectable } from '@nestjs/common';
import type { AuthorizationActor } from '../../../auth/authorization-actor';
import { CallRequestAccessPolicy } from '../../call-request-access.policy';
import type { CreateCallRequestDto } from '../../dto';

@Injectable()
export class CreateCallRequestUseCase {
  constructor(private readonly access: CallRequestAccessPolicy) {}

  execute(actor: AuthorizationActor, input: CreateCallRequestDto) {
    return this.access.create(actor, input);
  }
}
