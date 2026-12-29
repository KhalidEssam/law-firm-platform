import { OptionalField } from '../../common/request-validation';
import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  type RawBodyRequest,
} from '@nestjs/common';
import type { Request } from 'express';
import { IsEnum, IsUUID, Equals } from 'class-validator';
import { PaymentSource } from '@prisma/client';
import { Public } from '../../auth/decorators/public.decorator';
import { LocalGrants } from '../../auth/decorators/local-grants.decorator';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import type { AuthorizationActor } from '../../core/application/auth/authorization-actor';
import { PaymentService } from '../../core/application/payments/payment.service';
class CheckoutDto {
  @OptionalField() @Equals('save_card') cardConsent?: 'save_card';
  @IsEnum(PaymentSource) sourceType!: PaymentSource;
  @IsUUID() sourceId!: string;
}
@Controller('payments')
export class PaymentsController {
  constructor(private readonly service: PaymentService) {}
  @Post('intents')
  @LocalGrants(true)
  create(
    @CurrentUser() actor: AuthorizationActor,
    @Body() data: CheckoutDto,
    @Headers('idempotency-key') key: string,
  ) {
    return this.service.create(
      actor,
      data.sourceType,
      data.sourceId,
      key,
      data.cardConsent,
    );
  }
  @Get('intents/:id')
  @LocalGrants(true)
  get(
    @CurrentUser() actor: AuthorizationActor,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.service.get(actor, id);
  }
  @Public()
  @Post('webhooks/paymob')
  @HttpCode(202)
  webhook(@Req() req: RawBodyRequest<Request>, @Query('hmac') hmac: string) {
    return this.service.receive(req.rawBody, hmac);
  }
}
