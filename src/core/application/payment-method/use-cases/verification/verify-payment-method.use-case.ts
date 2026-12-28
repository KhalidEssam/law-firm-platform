import {
  requirePermission,
  type AuthorizationActor,
} from '../../../auth/authorization-actor';
// ============================================
// VERIFY PAYMENT METHOD USE CASE
// ============================================

import {
  Injectable,
  ServiceUnavailableException,
  Inject,
  NotFoundException,
} from '@nestjs/common';
import { type IPaymentMethodRepository } from '../../../../domain/payment-method/port/payment-method.repository';

import { PaymentMethodId } from '../../../../domain/payment-method/value-objects/payment-method.vo';

export interface VerifyPaymentMethodCommand {
  actor: AuthorizationActor;
  paymentMethodId: string;

  verificationCode?: string;
}

@Injectable()
export class VerifyPaymentMethodUseCase {
  constructor(
    @Inject('IPaymentMethodRepository')
    private readonly repository: IPaymentMethodRepository,
  ) {}

  async execute(command: VerifyPaymentMethodCommand): Promise<any> {
    requirePermission(command.actor, ['system'], 'verify:payment-methods');
    const paymentMethod = await this.repository.findById(
      PaymentMethodId.create(command.paymentMethodId),
    );

    if (!paymentMethod) {
      throw new NotFoundException('Payment method not found');
    }

    throw new ServiceUnavailableException(
      'Gateway verification is not configured',
    );
  }
}
