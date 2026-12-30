import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Patch,
  Post,
  Req,
} from '@nestjs/common';
import {
  Equals,
  IsIn,
  IsString,
  Matches,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import type { Request } from 'express';
import { CustomerOnboarding } from './customer-onboarding';

export class Confirmation {
  @Equals(true) confirm!: boolean;
}
export class Profile {
  @IsString()
  @MaxLength(120)
  @Matches(/^(?=.{2,120}$)\p{L}[\p{L}\p{M} .’'-]*\p{L}$/u)
  fullName!: string;
  @IsIn(['en', 'ar']) language!: 'en' | 'ar';
  @ValidateIf((_, value: unknown) => value !== undefined)
  @IsString()
  @MaxLength(80)
  @Matches(/^\p{L}[\p{L}\p{M} .’'-]*$/u)
  city?: string;
  @ValidateIf((_, value: unknown) => value !== undefined)
  @IsString()
  @MaxLength(80)
  @Matches(/^\p{L}[\p{L}\p{M} .’'-]*$/u)
  profession?: string;
  @Equals('terms-local-v1') terms!: string;
  @Equals('privacy-local-v1') privacy!: string;
}
export class SendCode {
  @IsString()
  @MaxLength(32)
  @Matches(/^\+[1-9][0-9 ()-]{7,31}$/)
  phone!: string;
}
export class CheckCode {
  @IsString() @Matches(/^\d{6}$/) code!: string;
}
@Controller('onboarding')
export class CustomerOnboardingController {
  constructor(private readonly service: CustomerOnboarding) {}
  @Get('current')
  @Header('Cache-Control', 'private, no-store')
  current(@Req() req: Request) {
    return this.service.act(req.headers, 'current');
  }
  @Post('register')
  @Header('Cache-Control', 'private, no-store')
  register(@Req() req: Request, @Body() body: Confirmation) {
    return this.service.act(req.headers, 'register', body);
  }
  @Patch('profile')
  @Header('Cache-Control', 'private, no-store')
  profile(@Req() req: Request, @Body() body: Profile) {
    return this.service.act(req.headers, 'profile', body);
  }
  @Post('mobile/send')
  @Header('Cache-Control', 'private, no-store')
  send(@Req() req: Request, @Body() body: SendCode) {
    return this.service.act(req.headers, 'send', body);
  }
  @Post('mobile/verify')
  @Header('Cache-Control', 'private, no-store')
  verify(@Req() req: Request, @Body() body: CheckCode) {
    return this.service.act(req.headers, 'verify', body);
  }
  @Post('submit')
  @Header('Cache-Control', 'private, no-store')
  submit(@Req() req: Request, @Body() body: Confirmation) {
    return this.service.act(req.headers, 'submit', body);
  }
  @Delete('current')
  @Header('Cache-Control', 'private, no-store')
  @HttpCode(204)
  async cancel(@Req() req: Request) {
    await this.service.act(req.headers, 'cancel');
  }
}
