import { FeaturePolicy } from '../../features/feature.module';
import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Header,
  HttpCode,
  Param,
  Optional,
  ParseUUIDPipe,
  Post,
  Req,
} from '@nestjs/common';
import {
  Equals,
  IsString,
  Matches,
  MaxLength,
  MinLength,
  ValidateIf,
} from 'class-validator';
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
import { CustomerWorkspace } from './customer-workspace';
import { customerOnly } from './customer-policy';

class StartDto {
  @ValidateIf((_, v: unknown) => v !== undefined)
  @Equals(true)
  enroll?: boolean;
}
class CodeDto {
  @Matches(/^[A-Za-z0-9_-]{43}$/) state: string;
  @Matches(/^[A-Za-z0-9_-]{43}$/) browser: string;
  @IsString() @MinLength(1) @MaxLength(4096) code: string;
}
type SessionRequest = AuthenticatedRequest & { applicationSessionId: string };

export function sessionCapabilities(actor: AuthenticatedUser) {
  const ownTickets =
    customerOnly(actor) &&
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
    private readonly features: FeaturePolicy,
    @Optional() private readonly workspace?: CustomerWorkspace,
  ) {}

  @Get('current')
  @Header('Cache-Control', 'private, no-store')
  async current(@Req() req: SessionRequest) {
    const { user } = req;
    const capabilities = sessionCapabilities(user);
    const customer = await this.workspace?.capabilities(req);
    const policy = this.features.accounts;
    if (policy) {
      const allowed =
        policy.profile && customer?.dashboard === true && customerOnly(user);
      return {
        status: user.status,
        roles: user.roles,
        permissions: [],
        capabilities: {
          ...capabilities,
          ownTickets: false,
          customer: {
            dashboard: allowed,
            profile: allowed,
            editProfile: false,
          },
        },
      };
    }
    return {
      status: user.status,
      roles: user.roles,
      permissions: user.permissions,
      capabilities: customer
        ? {
            ...capabilities,
            ownTickets: capabilities.ownTickets && customer.dashboard,
            customer,
          }
        : capabilities,
    };
  }

  @Get('current/tickets')
  @Roles(Role.USER)
  @Permissions(Permission.READ_SUPPORT_TICKETS)
  @LocalGrants(true)
  @Header('Cache-Control', 'private, no-store')
  async ownTickets(@Req() req: SessionRequest) {
    const { user } = req;
    if (
      !sessionCapabilities(user).ownTickets ||
      (this.workspace && !(await this.workspace.capabilities(req)).dashboard)
    )
      throw new ForbiddenException();
    return this.tickets.ownSummaries(user);
  }

  @Post('start')
  @Header('Cache-Control', 'no-store')
  start(@Body() input: StartDto) {
    return this.sessions.begin(input?.enroll === true);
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
