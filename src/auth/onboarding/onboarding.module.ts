import { Module } from '@nestjs/common';
import { PrismaModule } from '../../prisma/prisma.module';
import { CustomerOnboardingController } from './onboarding.controller';
import { CustomerOnboarding, LocalOtpDelivery } from './customer-onboarding';

@Module({
  imports: [PrismaModule],
  controllers: [CustomerOnboardingController],
  providers: [CustomerOnboarding, LocalOtpDelivery],
  exports: [CustomerOnboarding],
})
export class CustomerOnboardingModule {}
