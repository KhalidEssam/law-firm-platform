import { CardVerificationService } from '../../core/application/payment-method/card-verification.service';
import { Module } from '@nestjs/common';
import { GATEWAY, DISPATCH } from '../../core/domain/payments/gateway';
import { PaymentService } from '../../core/application/payments/payment.service';
import { PaymentWorker } from '../../core/application/payments/payment.worker';
import { PaymentsController } from '../../interface/http/payments.controller';

@Module({
  controllers: [PaymentsController],
  exports: [GATEWAY, CardVerificationService],
  providers: [
    CardVerificationService,
    PaymentService,
    PaymentWorker,
    { provide: GATEWAY, useValue: null },
    { provide: DISPATCH, useValue: null },
  ],
})
export class PaymentsModule {}
