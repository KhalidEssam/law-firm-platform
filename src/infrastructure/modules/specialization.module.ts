import { Module } from '@nestjs/common';
import { ProviderModule } from './provider.module';
import { ProviderExpertise } from '../persistence/provider/provider-expertise';
import {
  SpecializationController,
  ProviderSpecializationController,
} from '../../interface/http/specialization.controller';

@Module({
  imports: [ProviderModule],
  controllers: [SpecializationController, ProviderSpecializationController],
  providers: [ProviderExpertise],
})
export class SpecializationModule {}
