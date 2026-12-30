import {
  BadRequestException,
  Controller,
  ForbiddenException,
  Get,
  Header,
  Injectable,
  Req,
  ServiceUnavailableException,
  type OnModuleInit,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { Role } from '../../authorization/catalog';
import { LocalGrants } from '../decorators/local-grants.decorator';
import { Roles } from '../roles.decorator';
import type { AuthenticatedRequest } from '../types/authenticated-user.types';
import { customerOnly } from './customer-policy';
import { digest } from './session.config';

type SessionRequest = Pick<
  AuthenticatedRequest,
  'user' | 'headers' | 'method' | 'originalUrl'
> & { applicationSessionId: string };
type Profile = {
  fullName: string | null;
  city: string | null;
  profession: string | null;
  emailVerified: boolean;
  mobileVerified: boolean;
};
type Row = Profile & { activeSessions: number | null };

@Injectable()
export class CustomerWorkspace implements OnModuleInit {
  constructor(private readonly db: PrismaService) {}
  async onModuleInit() {
    const [check] = await this.db.$queryRaw<
      { ok: boolean }[]
    >`SELECT customer_private.ready() AS ok`;
    if (!check?.ok) throw new Error('Invalid customer workspace privileges');
  }
  private async read(
    req: SessionRequest,
    section: 'access' | 'dashboard' | 'profile',
  ) {
    if (!customerOnly(req.user) || !req.applicationSessionId) return;
    const token = /^Bearer (tf1_[\w-]{43})$/.exec(
      req.headers.authorization ?? '',
    )?.[1];
    if (!token) return;
    // Ownership comes from the authenticated request, never from route or query parameters.
    const [row] = await this.db.$queryRaw<
      Row[]
    >`SELECT * FROM customer_private.self_read(
     ${req.applicationSessionId},${req.user.userId},${digest(token)},${section})`.catch(
      () => {
        throw new ServiceUnavailableException('Customer workspace unavailable');
      },
    );
    return row;
  }
  async capabilities(req: SessionRequest) {
    const allowed = !!(await this.read(req, 'access'));
    return { dashboard: allowed, profile: allowed, editProfile: false };
  }
  private validate(req: SessionRequest) {
    if (
      req.method !== 'GET' ||
      req.originalUrl.includes('?') ||
      req.headers['transfer-encoding'] ||
      (req.headers['content-length'] && req.headers['content-length'] !== '0')
    )
      throw new BadRequestException('No input expected');
  }
  async dashboard(req: SessionRequest) {
    this.validate(req);
    const row = await this.read(req, 'dashboard');
    if (!row || row.activeSessions === null) throw new ForbiddenException();
    return {
      fullName: row.fullName,
      activeSessions: row.activeSessions,
      emailVerified: row.emailVerified,
      mobileVerified: row.mobileVerified,
    };
  }
  async profile(req: SessionRequest): Promise<Profile> {
    this.validate(req);
    const row = await this.read(req, 'profile');
    if (!row) throw new ForbiddenException();
    return {
      fullName: row.fullName,
      city: row.city,
      profession: row.profession,
      emailVerified: row.emailVerified,
      mobileVerified: row.mobileVerified,
    };
  }
}

@Roles(Role.USER)
@LocalGrants(true)
@Controller('customer')
export class CustomerController {
  constructor(private readonly workspace: CustomerWorkspace) {}
  @Get('dashboard')
  @Header('Cache-Control', 'private, no-store')
  dashboard(@Req() req: SessionRequest) {
    return this.workspace.dashboard(req);
  }
  @Get('profile')
  @Header('Cache-Control', 'private, no-store')
  profile(@Req() req: SessionRequest) {
    return this.workspace.profile(req);
  }
}
