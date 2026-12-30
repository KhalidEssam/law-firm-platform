import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  Header,
  HttpCode,
  HttpException,
  Inject,
  Injectable,
  OnModuleInit,
  Param,
  Patch,
  Post,
  Req,
  ServiceUnavailableException,
} from '@nestjs/common';
import {
  createHmac,
  createCipheriv,
  createDecipheriv,
  randomBytes,
} from 'node:crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { Role } from '../../authorization/catalog';
import { Roles } from '../roles.decorator';
import { LocalGrants } from '../decorators/local-grants.decorator';
import type { AuthenticatedRequest } from '../types/authenticated-user.types';
import { customerOnly, serviceReads } from './customer-policy';
import {
  SESSION_CONFIG,
  type SessionConfig,
  secret,
  digest,
} from './session.config';
import { isLegal, legalFields, legalRules } from './legal-command';
import { submissionMode } from './session.config';
import { SessionOidc } from './session-oidc';
import { TicketCategoryEnum } from '../../core/domain/support-ticket/value-objects/ticket-category.vo';

type Request = AuthenticatedRequest & { applicationSessionId: string };
const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
type Fields = Record<string, string>;
function invalid(): never {
  throw new BadRequestException('Invalid change');
}
function id(value: string) {
  return typeof value === 'string' && uuid.test(value) ? value : invalid();
}
const lengths: Record<string, [number, number]> = {
  city: [2, 80],
  profession: [2, 80],
  fullName: [2, 120],
  subject: [5, 200],
  description: [20, 10000],
  code: [1, 4096],
};
// Reject unknown fields, implicit conversions and unexpected combinations before fingerprinting.
export function command(input: unknown, action: string) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) invalid();
  const raw = input as Fields;
  if (isLegal(action))
    return { key: id(raw.key), data: legalFields(action, raw) };
  const keys: Record<string, string[]> = {
    profile: ['version', 'city', 'profession'],
    name: ['version', 'fullName'],
    create: ['subject', 'description', 'category'],
    edit: ['version', 'subject', 'description'],
    reopen: ['version'],
    read: [],
    unread: [],
    readAll: [],
    verify: ['state', 'browser', 'code'],
    cancel: [],
  };
  if (!Object.hasOwn(keys, action)) invalid();
  const allowed = keys[action];
  if (Object.keys(raw).some((k) => k !== 'key' && !allowed.includes(k)))
    invalid();
  const key = id(raw.key),
    data: Fields = {};
  for (const k of allowed) {
    if (action === 'profile' && k !== 'version' && raw[k] === undefined)
      continue;
    if (typeof raw[k] !== 'string') invalid();
    const v = raw[k].trim();
    if (k === 'version' && !/^(0|[1-9]\d{0,16})$/.test(v)) invalid();
    if (
      k === 'category' &&
      !Object.values(TicketCategoryEnum).includes(v as TicketCategoryEnum)
    )
      invalid();
    if ((k === 'state' || k === 'browser') && !/^[\w-]{43}$/.test(v)) invalid();
    const bounds = lengths[k];
    if (
      bounds &&
      (v.length < bounds[0] ||
        v.length > bounds[1] ||
        v.includes('\0') ||
        (k !== 'description' && /[\r\n]/.test(v)))
    )
      invalid();
    data[k] = v;
  }
  if (action === 'profile' && !data.city && !data.profession) invalid();
  if (Buffer.byteLength(JSON.stringify(input)) > 7500) invalid();
  return { key, data };
}

type Outcome = {
  error?: number;
  state: string;
  action: string;
  id?: string | null;
  started?: string;
  mfa?: boolean;
  sealed?: string | null;
};
const noStore = 'private, no-store';

@Injectable()
export abstract class CustomerCommands implements OnModuleInit {
  constructor(
    protected db: PrismaService,
    protected oidc: SessionOidc,
    @Inject(SESSION_CONFIG) private config: SessionConfig,
  ) {}
  async onModuleInit() {
    const [row] = await this.db.$queryRaw<
      { ok: boolean }[]
    >`SELECT customer_write.ready() AS ok`;
    if (!row?.ok) throw new Error('Invalid mutation privileges');
  }
  protected async run(
    req: Request,
    phase: string,
    key: string,
    action = '',
    target: string | null = null,
    data: Fields = {},
  ) {
    const { user, applicationSessionId: sid } = req;
    const credential = /^Bearer (tf1_[\w-]{43})$/.exec(
      req.headers.authorization ?? '',
    )?.[1];
    if (!credential || !customerOnly(user) || !sid)
      throw new ForbiddenException();
    if (
      req.originalUrl.includes('?') ||
      req.originalUrl.endsWith('/') ||
      req.originalUrl.includes('%')
    )
      invalid();
    const [row] = await this.db.$queryRaw<
      { result: Outcome }[]
    >`SELECT customer_write.run(${sid},${user.userId},${digest(credential)},${phase},${id(key)}::uuid,${action},${target}::text,${JSON.stringify(data)}::jsonb) AS result`.catch(
      () => {
        throw new ServiceUnavailableException('Change unavailable');
      },
    );
    if (!row?.result) throw new ServiceUnavailableException();
    if (row.result.error)
      throw new HttpException('Change rejected', row.result.error);
    return row.result;
  }
  protected mac(purpose: string, content: string) {
    if (!this.config.mutationKey) throw new ServiceUnavailableException();
    return createHmac('sha256', this.config.mutationKey)
      .update(purpose + '|' + content)
      .digest();
  }
  protected fp(
    key: string,
    action: string,
    target: string | null,
    data: Fields,
  ) {
    return this.mac(
      'customer-change',
      JSON.stringify([key, action, target, data]),
    ).toString('hex');
  }
  protected seal(sid: string, key: string, data: Fields) {
    const iv = randomBytes(12),
      cipher = createCipheriv(
        'aes-256-gcm',
        this.mac('draft', sid + '|' + key),
        iv,
      );
    return Buffer.concat([
      iv,
      cipher.update(JSON.stringify(data)),
      cipher.final(),
      cipher.getAuthTag(),
    ]).toString('base64url');
  }
  protected async commit(
    req: Request,
    input: unknown,
    action: string,
    target: string | null = null,
  ) {
    const { key, data } = command(input, action);
    if (target !== null) id(target);
    const result = await this.run(req, 'commit', key, action, target, {
      ...data,
      fp: this.fp(key, action, target, data),
    });
    if (result.state !== 'done') throw new HttpException('Review expired', 409);
    return result;
  }
}
@Roles(Role.USER)
@LocalGrants(true)
@Controller('customer')
export class MutationController extends CustomerCommands {
  @Patch('profile')
  @Header('Cache-Control', noStore)
  saveProfile(@Req() req: Request, @Body() input: unknown) {
    return this.commit(
      req,
      input,
      input && typeof input === 'object' && 'fullName' in input
        ? 'name'
        : 'profile',
    );
  }
  @Patch('notifications/:id/read')
  @Header('Cache-Control', noStore)
  markRead(
    @Req() req: Request,
    @Body() input: unknown,
    @Param('id') target: string,
  ) {
    return this.commit(req, input, 'read', target);
  }
  @Patch('notifications/:id/unread')
  @Header('Cache-Control', noStore)
  markUnread(
    @Req() req: Request,
    @Body() input: unknown,
    @Param('id') target: string,
  ) {
    return this.commit(req, input, 'unread', target);
  }
  @Post('notifications/read-all')
  @HttpCode(200)
  @Header('Cache-Control', noStore)
  markAll(@Req() req: Request, @Body() input: unknown) {
    return this.commit(req, input, 'readAll');
  }
  @Post('tickets')
  @HttpCode(200)
  @Header('Cache-Control', noStore)
  createTicket(@Req() req: Request, @Body() input: unknown) {
    return this.commit(req, input, 'create');
  }
  @Patch('tickets/:id')
  @Header('Cache-Control', noStore)
  editTicket(
    @Req() req: Request,
    @Body() input: unknown,
    @Param('id') target: string,
  ) {
    return this.commit(req, input, 'edit', target);
  }
  @Post('tickets/:id/reopen')
  @HttpCode(200)
  @Header('Cache-Control', noStore)
  reopenTicket(
    @Req() req: Request,
    @Body() input: unknown,
    @Param('id') target: string,
  ) {
    return this.commit(req, input, 'reopen', target);
  }

  @Post('changes/start')
  @HttpCode(200)
  @Header('Cache-Control', noStore)
  async stepUp(@Req() req: Request, @Body() input: unknown) {
    if (!input || typeof input !== 'object') invalid();
    const { action, target, ...payload } = input as Fields;
    if (
      action !== 'name' &&
      action !== 'reopen' &&
      !(submissionMode && ['submit', 'litigation'].includes(action))
    )
      invalid();
    const resource =
      action === 'reopen' || action === 'submit' ? id(target) : null;
    if (!resource && target !== undefined) invalid();
    const { key, data } = command(payload, action);
    const state = secret(),
      browser = secret(),
      location = await this.oidc.authorize(state, browser);
    const result = await this.run(req, 'begin', key, action, resource, {
      version: data.version,
      fp: this.fp(key, action, resource, data),
      binding: digest(state + ':' + browser),
      sealed: this.seal(req.applicationSessionId, key, data),
    });
    if (result.state !== 'pending') throw new ForbiddenException();
    return { location, browser };
  }
  @Post('changes/verify')
  @HttpCode(200)
  @Header('Cache-Control', noStore)
  async verifyChange(@Req() req: Request, @Body() input: unknown) {
    const {
      key,
      data: { state, browser, code },
    } = command(input, 'verify');
    const exchange = secret();
    const claimed = await this.run(req, 'claim', key, '', null, {
      binding: digest(state + ':' + browser),
      exchange: digest(exchange),
    });
    if (!claimed.started) throw new ForbiddenException();
    try {
      const { identity, mfaAt, expiresAt } = await this.oidc.exchange(
        { state, browser, code },
        new Date(claimed.started),
      );
      if (
        identity.sub !== req.user.sub ||
        identity.issuer !== req.user.issuer ||
        expiresAt <= new Date() ||
        !identity.roles.includes(Role.USER) ||
        (isLegal(claimed.action) &&
          (!submissionMode ||
            !identity.permissions.includes(
              serviceReads[legalRules[claimed.action][1]][1],
            ) ||
            !identity.permissions.includes(legalRules[claimed.action][0]) ||
            !identity.roles.includes(
              claimed.action === 'submit' ? Role.CLIENT : Role.SUBSCRIBER,
            ))) ||
        ((claimed.mfa || !identity.sub.startsWith('auth0|')) && !mfaAt) ||
        (claimed.action === 'reopen' &&
          (!identity.permissions.includes('update:support-tickets') ||
            !identity.permissions.includes('read:support-tickets')))
      )
        throw new ForbiddenException();
    } catch {
      await this.run(req, 'cancel', key);
      throw new ForbiddenException('Fresh authentication required');
    }
    return this.run(req, 'approve', key, '', null, {
      exchange: digest(exchange),
    });
  }
  @Post('changes/cancel')
  @HttpCode(200)
  @Header('Cache-Control', noStore)
  cancelChange(@Req() req: Request, @Body() input: unknown) {
    return this.run(req, 'cancel', command(input, 'cancel').key);
  }
  @Get('changes/:key')
  @Header('Cache-Control', noStore)
  async changeStatus(@Req() req: Request, @Param('key') key: string) {
    if (
      req.headers['transfer-encoding'] ||
      Number(req.headers['content-length'] ?? 0) !== 0
    )
      invalid();
    const { sealed, ...result } = await this.run(req, 'status', key);
    if (!sealed) return result;
    try {
      const bits = Buffer.from(sealed, 'base64url');
      const decipher = createDecipheriv(
        'aes-256-gcm',
        this.mac('draft', req.applicationSessionId + '|' + key),
        bits.subarray(0, 12),
      );
      decipher.setAuthTag(bits.subarray(-16));
      const data = JSON.parse(
        Buffer.concat([
          decipher.update(bits.subarray(12, -16)),
          decipher.final(),
        ]).toString(),
      ) as Fields;
      return {
        ...result,
        draft: command({ ...data, key }, result.action).data,
      };
    } catch {
      throw new ServiceUnavailableException();
    }
  }
}
