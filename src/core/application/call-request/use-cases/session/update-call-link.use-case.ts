import { Injectable } from '@nestjs/common';
import type { AuthorizationActor } from '../../../auth/authorization-actor';
import { CallRequestAccessPolicy } from '../../call-request-access.policy';
import type { UpdateCallLinkDto } from '../../dto';

@Injectable()
export class UpdateCallLinkUseCase {
  constructor(private readonly access: CallRequestAccessPolicy) {}

  execute(actor: AuthorizationActor, id: string, input: UpdateCallLinkDto) {
    return this.access.change(actor, id, { action: 'link', input });
  }
}
