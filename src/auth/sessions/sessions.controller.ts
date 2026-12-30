import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
} from '@nestjs/common';
import { IsString, Matches, MaxLength, MinLength } from 'class-validator';
import type { AuthenticatedRequest } from '../types/authenticated-user.types';
import { ApplicationSessions } from './application-sessions';

class CodeDto {
  @Matches(/^[A-Za-z0-9_-]{43}$/) state: string;
  @Matches(/^[A-Za-z0-9_-]{43}$/) browser: string;
  @IsString() @MinLength(1) @MaxLength(4096) code: string;
}
type SessionRequest = AuthenticatedRequest & { applicationSessionId: string };

@Controller('sessions')
export class SessionsController {
  constructor(private readonly sessions: ApplicationSessions) {}
  @Post('start')
  @Header('Cache-Control', 'no-store')
  start() {
    return this.sessions.begin();
  }
  @Post('callback')
  @Header('Cache-Control', 'no-store')
  callback(@Body() input: CodeDto) {
    return this.sessions.complete(input);
  }
  @Get()
  @Header('Cache-Control', 'no-store')
  list(@Req() req: SessionRequest) {
    return this.sessions.devices(req.user.userId, req.applicationSessionId);
  }
  @Post('rotate')
  @Header('Cache-Control', 'no-store')
  async rotate(@Req() req: SessionRequest) {
    const { token, expiresAt } = await this.sessions.authenticate(
      req.headers.authorization!.slice(7),
      true,
    );
    return { token, expiresAt };
  }
  @Delete('current')
  @HttpCode(204)
  logout(@Req() req: SessionRequest) {
    return this.sessions.logout(
      req.user.userId,
      req.applicationSessionId,
      req.applicationSessionId,
    );
  }
  @Delete('all')
  @HttpCode(204)
  all(@Req() req: SessionRequest) {
    return this.sessions.logout(
      req.user.userId,
      req.applicationSessionId,
      'all',
    );
  }
  @Delete(':id')
  @HttpCode(204)
  revoke(
    @Req() req: SessionRequest,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
  ) {
    return this.sessions.logout(req.user.userId, req.applicationSessionId, id);
  }
}
