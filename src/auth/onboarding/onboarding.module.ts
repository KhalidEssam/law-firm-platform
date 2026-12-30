import { Module } from '@nestjs/common';
import { PrismaModule } from '../../prisma/prisma.module';
import { CustomerOnboardingController } from './onboarding.controller';
import { CustomerOnboarding } from './customer-onboarding';
import { LocalOtpDelivery, OtpDelivery } from './otp-delivery';

@Module({
  imports: [PrismaModule],
  controllers: [CustomerOnboardingController],
  providers: [
    CustomerOnboarding,
    { provide: OtpDelivery, useClass: LocalOtpDelivery },
  ],
  exports: [CustomerOnboarding],
})
export class CustomerOnboardingModule {}
