// ============================================
// GET PAYMENT METHOD USE CASE
// ============================================

import {
  Injectable,
  Inject,
  NotFoundException,
  ForbiddenException,
} from '@nestjs/common';
import { type IPaymentMethodRepository } from '../../../../domain/payment-method/port/payment-method.repository';
import { PaymentMethod } from '../../../../domain/payment-method/entities/payment-method.entities';
import { PaymentMethodId } from '../../../../domain/payment-method/value-objects/payment-method.vo';

export interface GetPaymentMethodQuery {
  paymentMethodId: string;
  userId: string;
  roles: readonly string[];
}

@Injectable()
export class GetPaymentMethodUseCase {
  constructor(
    @Inject('IPaymentMethodRepository')
    private readonly repository: IPaymentMethodRepository,
  ) {}

  async execute(query: GetPaymentMethodQuery): Promise<any> {
    if (!query.userId?.trim()) throw new ForbiddenException();
    const staff = query.roles.some(
      (role) => role === 'admin' || role === 'platform',
    );
    const paymentMethod = await this.repository.findById(
      PaymentMethodId.create(query.paymentMethodId),
      { ownerId: staff ? undefined : query.userId },
    );
    if (
      !paymentMethod ||
      (!staff && paymentMethod.userId.getValue() !== query.userId)
    )
      throw new NotFoundException('Payment method not found');
    return this.toDto(paymentMethod);
  }

  private toDto(paymentMethod: PaymentMethod): any {
    return paymentMethod.toJSON();
  }
}
