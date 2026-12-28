import { recordLifecycle } from './document-history';
import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import {
  DocumentAccessPolicy as Policy,
  documentAudit,
  type DocumentLifecycle,
  type LifecycleCommand,
} from '../../../core/application/document/document-access.policy';

@Injectable()
export class PrismaDocumentLifecycle implements DocumentLifecycle {
  constructor(private readonly db: PrismaService) {}
  async change(command: LifecycleCommand) {
    const { role, required } = Policy.authorize(command);
    const { actor, action, serviceRequestId } = command;
    const bulk = action === 'delete-bulk';
    const restore = action === 'restore';
    try {
      return await this.db.$transaction(
        async (tx) => {
          const grants = await tx.$queryRaw<{ name: string }[]>`
 SELECT p.name FROM "User" u JOIN "UserRole" ur ON u.id=ur."userId"
 JOIN "Role" r ON r.id=ur."roleId" JOIN "RolePermission" rp ON r.id=rp."roleId"
 JOIN "Permission" p ON p.id=rp."permissionId"
 WHERE u.id=${actor.userId} AND u."profileStatus"='active' AND u."deletedAt" IS NULL
 AND r.name=${role} AND p.name IN (${Prisma.join(required)})
 AND ur."deletedAt" IS NULL AND r."deletedAt" IS NULL AND rp."deletedAt" IS NULL AND p."deletedAt" IS NULL
 FOR SHARE OF u,ur,r,rp,p`;
          if (!required.every((name) => grants.some((g) => g.name === name)))
            throw new ForbiddenException();
          if (serviceRequestId) {
            const parent = await tx.$queryRaw<{ id: string }[]>`
 SELECT id FROM "ServiceRequest" WHERE id=${serviceRequestId}
 AND "documentManagerId"=${actor.userId} AND "deletedAt" IS NULL
 AND "subscriberId"<>${actor.userId} AND "assignedProviderId" IS DISTINCT FROM ${actor.userId}
 AND status IN ('pending','assigned','scheduled','in_progress','quote_sent','quote_accepted','rescheduled')
 FOR UPDATE`;
            if (parent.length !== 1) throw new NotFoundException();
          }
          // Reject a whole batch containing a legacy multi-parent file.
          if (
            bulk &&
            (await tx.document.findFirst({
              where: {
                serviceRequestId,
                deletedAt: null,
                OR: [
                  { consultationId: { not: null } },
                  { litigationCaseId: { not: null } },
                  { legalOpinionId: { not: null } },
                  { supportTicketId: { not: null } },
                ],
              },
              select: { id: true },
            }))
          )
            throw new ConflictException('Ambiguous document parent');
          const where: Prisma.DocumentWhereInput = {
            consultationId: null,
            legalOpinionId: null,
            litigationCaseId: null,
            supportTicketId: null,
            serviceRequestId: serviceRequestId ?? null,
            ...(!serviceRequestId ? { uploadedBy: actor.userId } : {}),
            ...(!bulk ? { id: command.documentId } : {}),
            deletedAt: restore ? { not: null } : null,
          };
          const rows = await tx.document.findMany({
            where,
            select: { id: true },
            orderBy: { id: 'asc' },
          });
          if (!rows.length) {
            if (bulk) return 0;
            throw new NotFoundException();
          }
          const { count } = await tx.document.updateMany({
            where: { ...where, id: { in: rows.map((r) => r.id) } },
            data: { deletedAt: restore ? null : new Date() },
          });
          if (count !== rows.length)
            throw new ConflictException('Document state changed');
          await recordLifecycle(
            tx,
            rows.map((r) => r.id),
            actor.userId,
            restore ? 'DOCUMENT_RESTORED' : 'DOCUMENT_SOFT_DELETED',
            command.correlationId,
          );
          const details = {
            ...documentAudit(
              restore ? 'restore' : 'delete',
              Policy.correlation(command.correlationId),
            ),
            parentType: serviceRequestId ? 'service_request' : 'standalone',
            parentId: serviceRequestId ?? null,
          };
          await tx.auditLog.createMany({
            data: rows.map(({ id }) => ({
              userId: actor.userId,
              entityId: id,
              action: restore
                ? 'document.restored'
                : bulk
                  ? 'document.bulk_deleted'
                  : 'document.soft_deleted',
              details,
            })),
          });
          return count;
        },
        { isolationLevel: 'Serializable' },
      );
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        (error.code === 'P2034' ||
          (error.code === 'P2010' &&
            ['40001', '40P01'].includes(String(error.meta?.code))))
      )
        throw new ConflictException('Concurrent document change');
      throw error;
    }
  }
}
