import {
  requirePermission,
  type AuthorizationActor,
} from '../../../auth/authorization-actor';
// ============================================
// MARK PAYMENT METHOD AS USED USE CASE
// ============================================

import {
  BadRequestException,
  Injectable,
  Inject,
  NotFoundException,
} from '@nestjs/common';
import { type IPaymentMethodRepository } from '../../../../domain/payment-method/port/payment-method.repository';
import { PaymentMethodId } from '../../../../domain/payment-method/value-objects/payment-method.vo';

export interface MarkPaymentMethodAsUsedCommand {
  actor: AuthorizationActor;
  paymentMethodId: string;
}

@Injectable()
export class MarkPaymentMethodAsUsedUseCase {
  constructor(
    @Inject('IPaymentMethodRepository')
    private readonly repository: IPaymentMethodRepository,
  ) {}

  async execute(command: MarkPaymentMethodAsUsedCommand): Promise<void> {
    requirePermission(command.actor, ['system'], 'record:payment-methods');
    const paymentMethod = await this.repository.findById(
      PaymentMethodId.create(command.paymentMethodId),
    );

    if (!paymentMethod) {
      throw new NotFoundException('Payment method not found');
    }

    if (!paymentMethod.canBeUsed())
      throw new BadRequestException('Payment method unavailable');
    paymentMethod.markAsUsed();
    await this.repository.update(paymentMethod);
  }
}
