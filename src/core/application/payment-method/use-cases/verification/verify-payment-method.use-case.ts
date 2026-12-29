import { Injectable, BadRequestException } from '@nestjs/common';
import { CardVerificationService } from '../../card-verification.service';
import type { AuthorizationActor } from '../../../auth/authorization-actor';
export interface VerifyPaymentMethodCommand {
  actor: AuthorizationActor;
  paymentMethodId: string;
  verificationCode?: string;
}
@Injectable()
export class VerifyPaymentMethodUseCase {
  constructor(private readonly cards: CardVerificationService) {}
  async execute(command: VerifyPaymentMethodCommand) {
    if (command.verificationCode !== undefined)
      throw new BadRequestException('Manual verification unavailable');
    return this.cards.refresh(command.actor, command.paymentMethodId);
  }
}
