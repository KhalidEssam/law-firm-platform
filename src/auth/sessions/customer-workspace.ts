import {
  BadRequestException,
  Controller,
  ForbiddenException,
  Get,
  Header,
  Injectable,
  NotFoundException,
  Req,
  ServiceUnavailableException,
  type OnModuleInit,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { Role } from '../../authorization/catalog';
import { LocalGrants } from '../decorators/local-grants.decorator';
import { Roles } from '../roles.decorator';
import type { AuthenticatedRequest } from '../types/authenticated-user.types';
import { benefits, utc, type Snapshot } from './customer-benefits';
import { customerOnly, canRead, type Area } from './customer-policy';
import { digest, mutationMode, submissionMode } from './session.config';

type SessionRequest = Pick<
  AuthenticatedRequest,
  'user' | 'headers' | 'method' | 'originalUrl'
> & { applicationSessionId: string };
type Profile = {
  version?: string;
  fullName: string | null;
  city: string | null;
  profession: string | null;
  emailVerified: boolean;
  mobileVerified: boolean;
};
type Matter = {
  draft?: unknown;
  id: string;
  reference: string;
  status: string;
  submittedAt: string;
  finishedAt: string | null;
  scheduledAt: string | null;
};
export type RecordArea =
  | 'documents'
  | 'invoices'
  | 'transactions'
  | 'refunds'
  | 'disputes'
  | 'notifications'
  | 'tickets';
type RecordPage = {
  items: { section: RecordArea; id: string }[];
  totals: { currency: string; amountMinor: string | null }[];
  unread: number | null;
};
type Row = Profile & { activeSessions: number | null };

@Injectable()
export class CustomerWorkspace implements OnModuleInit {
  constructor(private readonly db: PrismaService) {}
  async onModuleInit() {
    const [check] = await this.db.$queryRaw<
      { ok: boolean }[]
    >`SELECT customer_private.records_ready() AS ok`;
    if (!check?.ok) throw new Error('Invalid customer workspace privileges');
  }
  private proof(req: SessionRequest) {
    if (!customerOnly(req.user) || !req.applicationSessionId) return;
    const token = /^Bearer (tf1_[\w-]{43})$/.exec(
      req.headers.authorization ?? '',
    )?.[1];
    return token ? digest(token) : undefined;
  }
  // Profile revision and fields must come from a single snapshot.
  private async read(req: SessionRequest, section: 'dashboard' | 'profile') {
    const proof = this.proof(req);
    if (!proof) return;
    // Ownership comes from the authenticated request, never from route or query parameters.
    if (mutationMode && section === 'profile') {
      const [record] = await this.db.$queryRaw<
        Row[]
      >`SELECT * FROM customer_write.profile(${req.applicationSessionId},${req.user.userId},${proof})`.catch(
        unavailable,
      );
      return record;
    }
    const [row] = await this.db.$queryRaw<
      Row[]
    >`SELECT * FROM customer_private.self_read(
     ${req.applicationSessionId},${req.user.userId},${proof},${section})`.catch(
      () => {
        throw new ServiceUnavailableException('Customer workspace unavailable');
      },
    );
    return row;
  }
  async capabilities(req: SessionRequest) {
    const proof = this.proof(req);
    const grants = proof
      ? (
          await this.db.$queryRaw<
            { areas: Area[] | null }[]
          >`SELECT customer_private.service_access(${req.applicationSessionId},${req.user.userId},${proof}) AS areas`.catch(
            unavailable,
          )
        )[0]?.areas
      : null;
    const allowed = Array.isArray(grants);
    const writable =
      mutationMode &&
      allowed &&
      (
        await this.db.$queryRaw<
          { enabled: boolean }[]
        >`SELECT customer_write.enabled() AS enabled`.catch(unavailable)
      )[0]?.enabled === true;
    const support = req.user.permissions.includes('read:support-tickets');
    const has = (area: Area) =>
      allowed && grants.includes(area) && canRead(req.user, area);
    return {
      dashboard: allowed,
      profile: allowed,
      editProfile: writable,
      ...(mutationMode
        ? {
            markNotifications: writable,
            createTicket:
              writable &&
              support &&
              req.user.permissions.includes('create:support-tickets'),
            updateTicket:
              writable &&
              support &&
              req.user.permissions.includes('update:support-tickets'),
          }
        : {}),
      ...(allowed
        ? {
            membership: true,
            documents: true,
            billing: true,
            notifications: true,
            tickets: req.user.permissions.includes('read:support-tickets'),
            quotas: true,
            consultations: has('consultations'),
            opinions: has('opinions'),
            cases: has('cases'),
            calls: has('calls'),
          }
        : {}),
    };
  }
  private validate(req: SessionRequest, page = false) {
    if (
      req.method !== 'GET' ||
      (!page && req.originalUrl.includes('?')) ||
      req.headers['transfer-encoding'] ||
      (req.headers['content-length'] && req.headers['content-length'] !== '0')
    )
      throw new BadRequestException('No input expected');
  }
  async plan(req: SessionRequest, section: 'membership' | 'quotas') {
    this.validate(req);
    const proof = this.proof(req);
    if (!proof) throw new ForbiddenException();
    const [row] = await this.db.$queryRaw<
      { data: Snapshot | null }[]
    >`SELECT customer_private.benefits(${req.applicationSessionId},${req.user.userId},${proof}) AS data`.catch(
      unavailable,
    );
    if (!row?.data) throw new ForbiddenException();
    const result = benefits(row.data);
    if (submissionMode && section === 'quotas') {
      const [extra] = await this.db.$queryRaw<
        { data: Snapshot | null }[]
      >`SELECT customer_write.quota_snapshot(${req.applicationSessionId},${req.user.userId},${proof}) AS data`.catch(
        unavailable,
      );
      if (!extra?.data) throw new ForbiddenException();
      return benefits(extra.data).quotas;
    }
    return result[section];
  }
  private location(
    req: SessionRequest,
    area: Area | RecordArea,
    detail: boolean,
  ) {
    const prefix = '/customer/' + area;
    const suffix = req.originalUrl.slice(prefix.length);
    const valid = detail
      ? /^\/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
      : /^(?:\?page=[1-9]\d{0,3})?$/;
    if (!req.originalUrl.startsWith(prefix) || !valid.test(suffix))
      throw new BadRequestException();
    const id = detail ? suffix.slice(1) : null;
    const page = detail || !suffix ? 1 : Number(suffix.slice(6));
    return { id, page };
  }
  async records(req: SessionRequest, area: RecordArea, detail = false) {
    this.validate(req, !detail);
    const proof = this.proof(req);
    if (
      !proof ||
      (area === 'tickets' &&
        !req.user.permissions.includes('read:support-tickets'))
    )
      throw new ForbiddenException();
    const { id, page } = this.location(req, area, detail);
    const [row] = await this.db.$queryRaw<
      { data: RecordPage | null }[]
    >`SELECT customer_private.records(${req.applicationSessionId},${req.user.userId},${proof},${area},${id}::text,${page}::int) AS data`.catch(
      unavailable,
    );
    if (!row?.data) throw new ForbiddenException();
    const { items, totals, unread } = row.data;
    if (items.some((item) => item.section !== area)) unavailable();
    if (detail) {
      if (items.length !== 1 || items[0].id !== id)
        throw new NotFoundException();
      if (!mutationMode && area === 'tickets')
        Reflect.deleteProperty(items[0], 'version');
      return items[0];
    }
    return {
      items: items.slice(0, 10),
      page,
      hasMore: page < 9999 && items.length > 10,
      totals,
      unread,
    };
  }
  async matters(req: SessionRequest, area: Area, detail = false) {
    this.validate(req, !detail);
    const proof = this.proof(req);
    if (!proof || !canRead(req.user, area)) throw new ForbiddenException();
    const { id, page } = this.location(req, area, detail);
    const [row] =
      submissionMode && area === 'opinions'
        ? await this.db.$queryRaw<
            { data: Matter[] | null }[]
          >`SELECT customer_write.opinions(${req.applicationSessionId},${req.user.userId},${proof},${id}::text,${page}::int) AS data`.catch(
            unavailable,
          )
        : await this.db.$queryRaw<
            { data: Matter[] | null }[]
          >`SELECT customer_private.matters(${req.applicationSessionId},${req.user.userId},${proof},${area},${id}::text,${page}::int) AS data`.catch(
            unavailable,
          );
    if (!row?.data) throw new ForbiddenException();
    const summary = (item: Matter) => ({
      id: item.id,
      reference: item.reference,
      status: item.status,
      submittedAt: utc(item.submittedAt),
    });
    if (!detail)
      return {
        items: row.data.slice(0, 10).map(summary),
        page,
        hasMore: page < 9999 && row.data.length > 10,
      };
    const item = row.data[0];
    // Only project customer-authored fields for drafts created by the pilot.
    if (!item || item.id !== id) throw new NotFoundException();
    return {
      ...summary(item),
      ...(submissionMode && area === 'opinions'
        ? { draft: item.draft ?? null }
        : {}),
      finishedAt: item.finishedAt ? utc(item.finishedAt) : null,
      scheduledAt: item.scheduledAt ? utc(item.scheduledAt) : null,
    };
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
      ...(mutationMode ? { version: row.version } : {}),
      city: row.city,
      profession: row.profession,
      emailVerified: row.emailVerified,
      mobileVerified: row.mobileVerified,
    };
  }
}

function unavailable(): never {
  throw new ServiceUnavailableException('Customer workspace unavailable');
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
  @Get('membership')
  @Header('Cache-Control', 'private, no-store')
  membership(@Req() req: SessionRequest) {
    return this.workspace.plan(req, 'membership');
  }
  @Get('quotas')
  @Header('Cache-Control', 'private, no-store')
  quotas(@Req() req: SessionRequest) {
    return this.workspace.plan(req, 'quotas');
  }
  @Get('consultations')
  @Header('Cache-Control', 'private, no-store')
  consultations(@Req() req: SessionRequest) {
    return this.workspace.matters(req, 'consultations');
  }
  @Get('opinions')
  @Header('Cache-Control', 'private, no-store')
  opinions(@Req() req: SessionRequest) {
    return this.workspace.matters(req, 'opinions');
  }
  @Get('cases')
  @Header('Cache-Control', 'private, no-store')
  cases(@Req() req: SessionRequest) {
    return this.workspace.matters(req, 'cases');
  }
  @Get('calls')
  @Header('Cache-Control', 'private, no-store')
  calls(@Req() req: SessionRequest) {
    return this.workspace.matters(req, 'calls');
  }
  @Get('consultations/:id')
  @Header('Cache-Control', 'private, no-store')
  consultationsDetail(@Req() req: SessionRequest) {
    return this.workspace.matters(req, 'consultations', true);
  }
  @Get('opinions/:id')
  @Header('Cache-Control', 'private, no-store')
  opinionsDetail(@Req() req: SessionRequest) {
    return this.workspace.matters(req, 'opinions', true);
  }
  @Get('cases/:id')
  @Header('Cache-Control', 'private, no-store')
  casesDetail(@Req() req: SessionRequest) {
    return this.workspace.matters(req, 'cases', true);
  }
  @Get('calls/:id')
  @Header('Cache-Control', 'private, no-store')
  callsDetail(@Req() req: SessionRequest) {
    return this.workspace.matters(req, 'calls', true);
  }
  @Get('documents')
  @Header('Cache-Control', 'private, no-store')
  documents(@Req() req: SessionRequest) {
    return this.workspace.records(req, 'documents');
  }
  @Get('documents/:id')
  @Header('Cache-Control', 'private, no-store')
  documentsDetail(@Req() req: SessionRequest) {
    return this.workspace.records(req, 'documents', true);
  }
  @Get('invoices')
  @Header('Cache-Control', 'private, no-store')
  invoices(@Req() req: SessionRequest) {
    return this.workspace.records(req, 'invoices');
  }
  @Get('invoices/:id')
  @Header('Cache-Control', 'private, no-store')
  invoicesDetail(@Req() req: SessionRequest) {
    return this.workspace.records(req, 'invoices', true);
  }
  @Get('transactions')
  @Header('Cache-Control', 'private, no-store')
  transactions(@Req() req: SessionRequest) {
    return this.workspace.records(req, 'transactions');
  }
  @Get('transactions/:id')
  @Header('Cache-Control', 'private, no-store')
  transactionsDetail(@Req() req: SessionRequest) {
    return this.workspace.records(req, 'transactions', true);
  }
  @Get('refunds')
  @Header('Cache-Control', 'private, no-store')
  refunds(@Req() req: SessionRequest) {
    return this.workspace.records(req, 'refunds');
  }
  @Get('refunds/:id')
  @Header('Cache-Control', 'private, no-store')
  refundsDetail(@Req() req: SessionRequest) {
    return this.workspace.records(req, 'refunds', true);
  }
  @Get('disputes')
  @Header('Cache-Control', 'private, no-store')
  disputes(@Req() req: SessionRequest) {
    return this.workspace.records(req, 'disputes');
  }
  @Get('disputes/:id')
  @Header('Cache-Control', 'private, no-store')
  disputesDetail(@Req() req: SessionRequest) {
    return this.workspace.records(req, 'disputes', true);
  }
  @Get('notifications')
  @Header('Cache-Control', 'private, no-store')
  notifications(@Req() req: SessionRequest) {
    return this.workspace.records(req, 'notifications');
  }
  @Get('notifications/:id')
  @Header('Cache-Control', 'private, no-store')
  notificationsDetail(@Req() req: SessionRequest) {
    return this.workspace.records(req, 'notifications', true);
  }
  @Get('tickets')
  @Header('Cache-Control', 'private, no-store')
  tickets(@Req() req: SessionRequest) {
    return this.workspace.records(req, 'tickets');
  }
  @Get('tickets/:id')
  @Header('Cache-Control', 'private, no-store')
  ticketsDetail(@Req() req: SessionRequest) {
    return this.workspace.records(req, 'tickets', true);
  }
}
