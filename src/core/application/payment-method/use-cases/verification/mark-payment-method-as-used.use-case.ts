import { Injectable } from '@nestjs/common';
import { CardVerificationService } from '../../card-verification.service';
import type { AuthorizationActor } from '../../../auth/authorization-actor';
export interface MarkPaymentMethodAsUsedCommand {
  actor: AuthorizationActor;
  paymentMethodId: string;
  eventId: string;
}
@Injectable()
export class MarkPaymentMethodAsUsedUseCase {
  constructor(private readonly cards: CardVerificationService) {}
  async execute(command: MarkPaymentMethodAsUsedCommand) {
    return this.cards.record(
      command.actor,
      command.paymentMethodId,
      command.eventId,
      'used',
    );
  }
}
