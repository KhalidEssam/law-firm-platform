import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Injectable,
  Param,
  Patch,
  Post,
  Req,
  ForbiddenException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { LocalGrants } from '../decorators/local-grants.decorator';
import { Roles } from '../roles.decorator';
import { Role } from '../../authorization/catalog';
import { customerOnly, canRead } from './customer-policy';
import { digest } from './session.config';
import { CustomerCommands } from './customer-mutations';
import { legalRules, type LegalAction } from './legal-command';
import type { AuthenticatedRequest } from '../types/authenticated-user.types';

type Request = AuthenticatedRequest & { applicationSessionId: string };
const noStore = 'private, no-store';

@Injectable()
export class LegalServiceSubmissionService extends CustomerCommands {
  async onModuleInit() {
    await super.onModuleInit();
    const [row] = await this.db.$queryRaw<
      { ok: boolean }[]
    >`SELECT customer_write.submissions_ready() AS ok`;
    if (!row?.ok) throw new Error('Invalid submission privileges');
  }
  async eligibility(req: Request) {
    const token = /^Bearer (tf1_[\w-]{43})$/.exec(
      req.headers.authorization ?? '',
    )?.[1];
    if (
      !customerOnly(req.user) ||
      !token ||
      req.originalUrl !== '/customer/submissions/eligibility' ||
      req.headers['transfer-encoding'] ||
      Number(req.headers['content-length'] ?? 0) !== 0
    )
      throw new ForbiddenException();
    const [row] = await this.db.$queryRaw<
      { data: unknown }[]
    >`SELECT customer_write.eligibility(${req.applicationSessionId},${req.user.userId},${digest(token)}) AS data`.catch(
      () => {
        throw new ServiceUnavailableException();
      },
    );
    if (!row?.data) throw new ForbiddenException();
    return row.data;
  }
  submit(
    req: Request,
    input: unknown,
    action: LegalAction,
    target: string | null = null,
  ) {
    const [permission, area] = legalRules[action];
    if (!canRead(req.user, area) || !req.user.permissions.includes(permission))
      throw new ForbiddenException();
    return this.commit(req, input, action, target);
  }
}
@Roles(Role.USER)
@LocalGrants(true)
@Controller('customer')
export class SubmissionController {
  constructor(private service: LegalServiceSubmissionService) {}
  @Get('submissions/eligibility')
  @Header('Cache-Control', noStore)
  eligibility(@Req() req: Request) {
    return this.service.eligibility(req);
  }
  @Post('consultations')
  @HttpCode(200)
  @Header('Cache-Control', noStore)
  consult(@Req() req: Request, @Body() body: unknown) {
    return this.service.submit(req, body, 'consult');
  }
  @Post('opinions')
  @HttpCode(200)
  @Header('Cache-Control', noStore)
  draft(@Req() req: Request, @Body() body: unknown) {
    return this.service.submit(req, body, 'draft');
  }
  @Patch('opinions/:id')
  @Header('Cache-Control', noStore)
  revise(@Req() req: Request, @Body() body: unknown, @Param('id') id: string) {
    return this.service.submit(req, body, 'revise', id);
  }
  @Post('opinions/:id/submit')
  @HttpCode(200)
  @Header('Cache-Control', noStore)
  submitOpinion(
    @Req() req: Request,
    @Body() body: unknown,
    @Param('id') id: string,
  ) {
    return this.service.submit(req, body, 'submit', id);
  }
  @Post('cases')
  @HttpCode(200)
  @Header('Cache-Control', noStore)
  litigation(@Req() req: Request, @Body() body: unknown) {
    return this.service.submit(req, body, 'litigation');
  }
  @Post('calls')
  @HttpCode(200)
  @Header('Cache-Control', noStore)
  requestCall(@Req() req: Request, @Body() body: unknown) {
    return this.service.submit(req, body, 'call');
  }
}
