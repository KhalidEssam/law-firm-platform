import {
  Body,
  Controller,
  Get,
  Headers,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import { IsEnum, IsInt, IsPositive } from 'class-validator';
import { PurchaseOperation } from '@prisma/client';
import { LocalGrants } from '../../auth/decorators/local-grants.decorator';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import type { AuthorizationActor } from '../../core/application/auth/authorization-actor';
import { MembershipPurchaseService } from '../../core/application/membership/entitlements/membership-purchase.service';
class PurchaseDto {
  @IsInt() @IsPositive() tierId!: number;
  @IsEnum(PurchaseOperation) operation!: PurchaseOperation;
}
@LocalGrants(true)
@Controller('membership-purchases')
export class MembershipPurchasesController {
  constructor(private readonly service: MembershipPurchaseService) {}
  @Post()
  create(
    @CurrentUser() actor: AuthorizationActor,
    @Body() body: PurchaseDto,
    @Headers('idempotency-key') key: string,
  ) {
    return this.service.create(actor, body.tierId, body.operation, key);
  }
  @Get(':id')
  get(
    @CurrentUser() actor: AuthorizationActor,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.service.get(actor, id);
  }
}
