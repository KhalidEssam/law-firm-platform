import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Header,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
} from '@nestjs/common';
import { IsString, Matches, MaxLength, MinLength } from 'class-validator';
import type {
  AuthenticatedRequest,
  AuthenticatedUser,
} from '../types/authenticated-user.types';
import { Role, Permission } from '../../authorization/catalog';
import { GetUserSupportTicketsUseCase } from '../../core/application/support-ticket/use-cases';
import { Roles } from '../roles.decorator';
import { Permissions } from '../permissions.decorator';
import { LocalGrants } from '../decorators/local-grants.decorator';
import { ApplicationSessions } from './application-sessions';

class CodeDto {
  @Matches(/^[A-Za-z0-9_-]{43}$/) state: string;
  @Matches(/^[A-Za-z0-9_-]{43}$/) browser: string;
  @IsString() @MinLength(1) @MaxLength(4096) code: string;
}
type SessionRequest = AuthenticatedRequest & { applicationSessionId: string };

const customerRoles = new Set<string>([
  Role.USER,
  Role.CLIENT,
  Role.SUBSCRIBER,
]);

export function sessionCapabilities(actor: AuthenticatedUser) {
  const ownTickets =
    actor.status === 'active' &&
    actor.kind !== 'service' &&
    actor.roles.includes(Role.USER) &&
    actor.roles.every((role) => customerRoles.has(role)) &&
    actor.permissions.includes(Permission.READ_SUPPORT_TICKETS);
  return {
    ownTickets,
    account: false,
    portal: false,
    work: false,
    admin: false,
  };
}

@Controller('sessions')
export class SessionsController {
  constructor(
    private readonly sessions: ApplicationSessions,
    private readonly tickets: GetUserSupportTicketsUseCase,
  ) {}

  @Get('current')
  @Header('Cache-Control', 'private, no-store')
  current(@Req() { user }: SessionRequest) {
    return {
      status: user.status,
      roles: user.roles,
      permissions: user.permissions,
      capabilities: sessionCapabilities(user),
    };
  }

  @Get('current/tickets')
  @Roles(Role.USER)
  @Permissions(Permission.READ_SUPPORT_TICKETS)
  @LocalGrants(true)
  @Header('Cache-Control', 'private, no-store')
  async ownTickets(@Req() { user }: SessionRequest) {
    if (!sessionCapabilities(user).ownTickets) throw new ForbiddenException();
    const rows = await this.tickets.execute(user, user.userId, {
      limit: 10,
      offset: 0,
    });
    return rows.map(({ ticketNumber, status, createdAt }) => ({
      ticketNumber,
      status,
      createdAt,
    }));
  }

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
