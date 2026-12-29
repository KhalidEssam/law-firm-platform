import { Role, Permission } from '../../../../../authorization/catalog';
import {
  requirePermission,
  type AuthorizationActor,
} from '../../../auth/authorization-actor';
// ============================================
// RESET FAILED ATTEMPTS USE CASE
// ============================================

import { Injectable, Inject, NotFoundException } from '@nestjs/common';
import { type IPaymentMethodRepository } from '../../../../domain/payment-method/port/payment-method.repository';

import { PaymentMethodId } from '../../../../domain/payment-method/value-objects/payment-method.vo';

export interface ResetFailedAttemptsCommand {
  actor: AuthorizationActor;
  paymentMethodId: string;
}

@Injectable()
export class ResetFailedAttemptsUseCase {
  constructor(
    @Inject('IPaymentMethodRepository')
    private readonly repository: IPaymentMethodRepository,
  ) {}

  async execute(command: ResetFailedAttemptsCommand): Promise<any> {
    requirePermission(
      command.actor,
      [Role.SYSTEM_ADMIN],
      Permission.RECOVER_PAYMENT_METHODS,
    );
    const paymentMethod = await this.repository.findById(
      PaymentMethodId.create(command.paymentMethodId),
    );

    if (!paymentMethod) {
      throw new NotFoundException('Payment method not found');
    }

    paymentMethod.resetFailedAttempts();

    const updated = await this.repository.update(
      paymentMethod,
      command.actor.userId,
    );
    return {
      id: updated.id.getValue(),
      failedAttempts: updated.failedAttempts,
      isActive: updated.isActive,
    };
  }
}
