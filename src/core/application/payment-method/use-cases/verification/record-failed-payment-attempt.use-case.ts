import { Injectable } from '@nestjs/common';
import { CardVerificationService } from '../../card-verification.service';
import type { AuthorizationActor } from '../../../auth/authorization-actor';
export interface RecordFailedPaymentAttemptCommand {
  actor: AuthorizationActor;
  paymentMethodId: string;
  eventId: string;
}
@Injectable()
export class RecordFailedPaymentAttemptUseCase {
  constructor(private readonly cards: CardVerificationService) {}
  async execute(command: RecordFailedPaymentAttemptCommand) {
    return this.cards.record(
      command.actor,
      command.paymentMethodId,
      command.eventId,
      'failed',
    );
  }
}
