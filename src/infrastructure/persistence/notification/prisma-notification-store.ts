import { Role } from '../../../authorization/catalog';
import {
  Injectable,
  ConflictException,
  NotFoundException,
  ForbiddenException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import {
  NotificationStore,
  type NotificationSession,
} from '../../../core/application/notification/notification-store';
import { eligibleProfessional } from '../shared/eligible-professional';
import { PrismaNotificationRepository } from './prisma-notification.repository';
import { PrismaNotificationPreferenceRepository } from './prisma-notification-preference.repository';
import { PrismaMessageTemplateRepository } from './prisma-message-template.repository';

class Session implements NotificationSession {
  readonly inbox: PrismaNotificationRepository;
  readonly templates: PrismaMessageTemplateRepository;
  readonly preferences: PrismaNotificationPreferenceRepository;
  constructor(private readonly db: Prisma.TransactionClient) {
    this.inbox = new PrismaNotificationRepository(db);
    this.templates = new PrismaMessageTemplateRepository(db);
    this.preferences = new PrismaNotificationPreferenceRepository(db);
  }
  recipient(id: string) {
    return this.db.user.findFirstOrThrow({
      where: { id, deletedAt: null, profileStatus: 'active' },
      select: { email: true, emailVerified: true },
    });
  }
  async verifyAdmin(id: string) {
    const allowed = await this.db.userRole.findFirst({
      where: {
        userId: id,
        deletedAt: null,
        role: { name: { in: ['admin', Role.SYSTEM_ADMIN] }, deletedAt: null },
      },
      select: { userId: true },
    });
    if (!allowed) throw new ForbiddenException();
  }
  async verifyWorker(id: string) {
    const allowed = await this.db.userRole.findFirst({
      where: {
        userId: id,
        deletedAt: null,
        user: { deletedAt: null, profileStatus: 'active' },
        role: {
          name: 'system',
          deletedAt: null,
          permissions: {
            some: {
              deletedAt: null,
              permission: { deletedAt: null, name: 'notification:dispatch' },
            },
          },
        },
      },
      select: { userId: true },
    });
    if (!allowed) throw new ForbiddenException();
  }
  async verifyReference(userId: string, kind: string, id?: string) {
    const db = this.db;
    if (kind === 'membership') {
      const row = await db.membership.findFirstOrThrow({
        where: { userId, id },
        select: { id: true },
      });
      return { kind, id: row.id };
    }
    if (!id) throw new NotFoundException();
    const where = { id, deletedAt: null };
    const select = { subscriberId: true, assignedProviderId: true };
    let request:
      | { subscriberId: string; assignedProviderId: string | null }
      | undefined;
    switch (kind) {
      case 'consultation':
        request = await db.consultationRequest.findFirstOrThrow({
          where,
          select,
        });
        break;
      case 'legal_opinion':
        request = await db.legalOpinionRequest.findFirstOrThrow({
          where,
          select,
        });
        break;
      case 'litigation':
        request = await db.litigationCase.findFirstOrThrow({ where, select });
        break;
      case 'service':
        request = await db.serviceRequest.findFirstOrThrow({ where, select });
        break;
      case 'call':
        request = await db.callRequest.findFirstOrThrow({ where, select });
        break;
      case 'invoice':
        await db.membershipInvoice.findFirstOrThrow({
          where: { id, membership: { userId } },
          select: { id: true },
        });
        break;
      case 'transaction':
        await db.transactionLog.findFirstOrThrow({
          where: { id, userId },
          select: { id: true },
        });
        break;
      case 'refund':
        await db.refund.findFirstOrThrow({
          where: { id, userId },
          select: { id: true },
        });
        break;
      case 'user':
        if (id !== userId) throw new NotFoundException();
        break;
      case 'role':
        await db.userRole.findFirstOrThrow({
          where: { userId, role: { name: id } },
          select: { userId: true },
        });
        break;
      default:
        throw new NotFoundException();
    }
    if (request && request.subscriberId !== userId) {
      if (
        request.assignedProviderId !== userId ||
        !(await eligibleProfessional(
          db,
          userId,
          false,
          kind === 'consultation' ? ['provider'] : undefined,
        ))
      )
        throw new NotFoundException();
    }
    return { kind, id };
  }
  async audit(
    userId: string | null,
    action: string,
    entityId: string,
    details: Record<string, string | number | boolean>,
  ) {
    await this.db.auditLog.create({
      data: { userId, action, entityId, details },
    });
  }
}
@Injectable()
export class PrismaNotificationStore extends NotificationStore {
  constructor(private readonly db: PrismaService) {
    super();
  }
  async run<T>(work: (tx: NotificationSession) => Promise<T>): Promise<T> {
    try {
      return await this.db.$transaction((tx) => work(new Session(tx)), {
        isolationLevel: 'Serializable',
        timeout: 15000,
      });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError) {
        if (err.code === 'P2025') throw new NotFoundException();
        if (['P2034', 'P2002'].includes(err.code))
          throw new ConflictException(
            'Concurrent or duplicate notification change',
          );
      }
      throw err;
    }
  }
}
