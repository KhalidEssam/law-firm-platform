// ============================================
// PAYMENT METHOD PRISMA REPOSITORY
// Infrastructure Layer - Database Adapter
// ============================================
import {
  displayLabel,
  methodEvent,
  withdraw,
  verifiedMethod,
  usableMethod,
} from '../../../core/application/payment-method/method-policy';
import {
  Injectable,
  ForbiddenException,
  ConflictException,
} from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';
import {
  IPaymentMethodRepository,
  PaymentMethodFilters,
  PaginationParams,
  PaginatedResult,
  PaginationMeta,
  PaymentMethodStatistics,
} from '../../../core/domain/payment-method/port/payment-method.repository';
import { PaymentMethod } from '../../../core/domain/payment-method/entities/payment-method.entities';
import {
  PaymentMethodId,
  UserId,
  PaymentMethodType,
  PaymentMethodTypeEnum,
  PaymentMethodDetailsFactory,
  expiry,
  PaymentNickname,
  // CardDetails,
} from '../../../core/domain/payment-method/value-objects/payment-method.vo';
import {
  PaymentMethod as PrismaPaymentMethod,
  PaymentMethodType as PrismaPaymentMethodType,
  Prisma,
} from '@prisma/client';

// ============================================
// PAYMENT METHOD TYPE MAPPER
// ============================================
class PaymentMethodTypeMapper {
  private static readonly toPrismaMap: Record<
    PaymentMethodTypeEnum,
    PrismaPaymentMethodType
  > = {
    [PaymentMethodTypeEnum.CREDIT_CARD]: PrismaPaymentMethodType.credit_card,
    [PaymentMethodTypeEnum.DEBIT_CARD]: PrismaPaymentMethodType.debit_card,
    [PaymentMethodTypeEnum.WALLET]: PrismaPaymentMethodType.wallet,
    [PaymentMethodTypeEnum.BANK_TRANSFER]:
      PrismaPaymentMethodType.bank_transfer,
    [PaymentMethodTypeEnum.GOOGLE_PAY]: PrismaPaymentMethodType.google_pay,
    [PaymentMethodTypeEnum.APPLE_PAY]: PrismaPaymentMethodType.apple_pay,
    [PaymentMethodTypeEnum.MADA]: PrismaPaymentMethodType.mada,
  };

  private static readonly toDomainMap: Record<
    PrismaPaymentMethodType,
    PaymentMethodTypeEnum
  > = {
    [PrismaPaymentMethodType.credit_card]: PaymentMethodTypeEnum.CREDIT_CARD,
    [PrismaPaymentMethodType.debit_card]: PaymentMethodTypeEnum.DEBIT_CARD,
    [PrismaPaymentMethodType.wallet]: PaymentMethodTypeEnum.WALLET,
    [PrismaPaymentMethodType.bank_transfer]:
      PaymentMethodTypeEnum.BANK_TRANSFER,
    [PrismaPaymentMethodType.mada]: PaymentMethodTypeEnum.MADA,
    [PrismaPaymentMethodType.google_pay]: PaymentMethodTypeEnum.GOOGLE_PAY,
    [PrismaPaymentMethodType.apple_pay]: PaymentMethodTypeEnum.APPLE_PAY,
  };

  static toPrisma(type: PaymentMethodType): PrismaPaymentMethodType {
    return this.toPrismaMap[type.getValue() as PaymentMethodTypeEnum];
  }

  static toPrismaFromString(type: string): PrismaPaymentMethodType {
    return type as PrismaPaymentMethodType;
  }

  static toDomain(prismaType: PrismaPaymentMethodType): PaymentMethodType {
    return PaymentMethodType.create(this.toDomainMap[prismaType]);
  }
}

@Injectable()
export class PrismaPaymentMethodRepository implements IPaymentMethodRepository {
  constructor(private readonly prisma: PrismaService) {}
  private readonly versions = new WeakMap<PaymentMethod, PrismaPaymentMethod>();
  async save(method: PaymentMethod) {
    const data = this.toPrisma(method);
    return this.prisma.$transaction(async (tx) => {
      const created = await tx.paymentMethod.create({
        data: { ...data, state: 'unverified', isDefault: false },
      });
      await methodEvent(tx, created.userId, 'created', {
        methodId: created.id,
      });
      return this.toDomain(created);
    });
  }
  async update(method: PaymentMethod, actorId?: string) {
    const previous = this.versions.get(method);
    if (!previous) throw new ConflictException('Reload payment method');
    const { id, userId, revision } = previous;
    const data = this.toPrisma(method);
    const edited = method.credentialsChanged;
    const revoke = method.isDeleted() || edited || !!previous.deletedAt;
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "User" WHERE id=${userId} FOR UPDATE`;
      if (
        actorId &&
        !(await tx.userRole.findFirst({
          where: {
            userId: actorId,
            deletedAt: null,
            user: { deletedAt: null, profileStatus: 'active' },
            role: {
              name: 'system_admin',
              deletedAt: null,
              permissions: {
                some: {
                  deletedAt: null,
                  permission: {
                    name: 'recover:payment-methods',
                    deletedAt: null,
                  },
                },
              },
            },
          },
        }))
      )
        throw new ForbiddenException();
      if (method.isDefault) {
        if (
          revoke ||
          !(await tx.paymentMethod.findFirst({
            where: { id, userId, revision, ...usableMethod() },
          }))
        )
          throw new ConflictException('Payment method unavailable');
        await tx.paymentMethod.updateMany({
          where: { userId, isDefault: true, id: { not: id } },
          data: {
            isDefault: false,
            revision: { increment: 1 },
            updatedAt: new Date(),
          },
        });
      }
      if (revoke) await withdraw(tx, id);
      const result = await tx.paymentMethod.updateMany({
        where: { id, userId, revision },
        data: {
          ...data,
          revision: { increment: 1 },
          updatedAt: new Date(),
          ...(revoke
            ? {
                state:
                  previous.state === 'unverified' ? 'unverified' : 'revoked',
                isDefault: false,
              }
            : {}),
        },
      });
      if (result.count !== 1)
        throw new ConflictException('Payment method changed');
      const kind = actorId
        ? 'recovered'
        : method.isDeleted()
          ? 'removed'
          : previous.deletedAt
            ? 'restored'
            : edited
              ? 'details_changed'
              : method.isDefault && !previous.isDefault
                ? 'default'
                : previous.isActive !== method.isActive
                  ? method.isActive
                    ? 'activated'
                    : 'deactivated'
                  : 'updated';
      await methodEvent(tx, userId, kind, {
        methodId: id,
        actorId: actorId ?? userId,
      });
      return this.toDomain(
        await tx.paymentMethod.findUniqueOrThrow({ where: { id } }),
        !revoke && method.isVerified,
      );
    });
  }
  private async hydrate(rows: PrismaPaymentMethod[]) {
    const verified = new Set(
      (
        await this.prisma.paymentMethod.findMany({
          where: { id: { in: rows.map((x) => x.id) }, ...verifiedMethod() },
          select: { id: true },
        })
      ).map((x) => x.id),
    );
    return rows.map((row) => this.toDomain(row, verified.has(row.id)));
  }
  async findById(
    id: PaymentMethodId,
    scope?: { ownerId?: string; includeDeleted?: boolean },
  ): Promise<PaymentMethod | null> {
    const paymentMethod = await this.prisma.paymentMethod.findUnique({
      where: {
        id: id.getValue(),
        deletedAt: scope?.includeDeleted ? undefined : null,
        userId: scope?.ownerId,
      },
    });

    if (!paymentMethod?.details) return null;

    return (await this.hydrate([paymentMethod]))[0];
  }

  async findByUserId(
    userId: UserId,
    pagination?: PaginationParams,
  ): Promise<PaginatedResult<PaymentMethod>> {
    const page = pagination?.page || 1;
    const limit = pagination?.limit || 10;
    const skip = (page - 1) * limit;
    const sortBy = pagination?.sortBy || 'createdAt';
    const sortOrder = pagination?.sortOrder || 'desc';

    const where = { userId: userId.getValue(), deletedAt: null };

    const [data, total] = await Promise.all([
      this.prisma.paymentMethod.findMany({
        where,
        skip,
        take: limit,
        orderBy: { [sortBy]: sortOrder },
      }),
      this.prisma.paymentMethod.count({ where }),
    ]);

    return {
      data: await this.hydrate(data),
      pagination: this.buildPaginationMeta(page, limit, total),
    };
  }

  async findDefaultByUserId(userId: UserId): Promise<PaymentMethod | null> {
    const paymentMethod = await this.prisma.paymentMethod.findFirst({
      where: {
        userId: userId.getValue(),
        isDefault: true,
        ...usableMethod(),
      },
    });

    if (!paymentMethod) return null;

    return this.toDomain(paymentMethod, true);
  }

  async findActiveByUserId(
    userId: UserId,
    pagination?: PaginationParams,
  ): Promise<PaginatedResult<PaymentMethod>> {
    const page = pagination?.page || 1;
    const limit = pagination?.limit || 10;
    const skip = (page - 1) * limit;
    const sortBy = pagination?.sortBy || 'createdAt';
    const sortOrder = pagination?.sortOrder || 'desc';

    const where = {
      userId: userId.getValue(),
      isActive: true,
      deletedAt: null,
    };

    const [data, total] = await Promise.all([
      this.prisma.paymentMethod.findMany({
        where,
        skip,
        take: limit,
        orderBy: { [sortBy]: sortOrder },
      }),
      this.prisma.paymentMethod.count({ where }),
    ]);

    return {
      data: await this.hydrate(data),
      pagination: this.buildPaginationMeta(page, limit, total),
    };
  }

  async findByType(
    type: PaymentMethodType,
    pagination?: PaginationParams,
  ): Promise<PaginatedResult<PaymentMethod>> {
    const page = pagination?.page || 1;
    const limit = pagination?.limit || 10;
    const skip = (page - 1) * limit;
    const sortBy = pagination?.sortBy || 'createdAt';
    const sortOrder = pagination?.sortOrder || 'desc';

    const where: Prisma.PaymentMethodWhereInput = {
      type: PaymentMethodTypeMapper.toPrisma(type),
      deletedAt: null,
    };

    const [data, total] = await Promise.all([
      this.prisma.paymentMethod.findMany({
        where,
        skip,
        take: limit,
        orderBy: { [sortBy]: sortOrder },
      }),
      this.prisma.paymentMethod.count({ where }),
    ]);

    return {
      data: await this.hydrate(data),
      pagination: this.buildPaginationMeta(page, limit, total),
    };
  }

  async findExpiringSoon(
    days: number = 30,
    pagination?: PaginationParams,
  ): Promise<PaginatedResult<PaymentMethod>> {
    const page = pagination?.page || 1;
    const limit = pagination?.limit || 10;
    const skip = (page - 1) * limit;
    const sortBy = pagination?.sortBy || 'createdAt';
    const sortOrder = pagination?.sortOrder || 'desc';

    // Calculate expiry threshold
    const thresholdDate = new Date();
    thresholdDate.setDate(thresholdDate.getDate() + days);

    // This is a simplified version - in production, you'd query JSON fields properly
    // For now, we'll fetch all cards and filter in memory (not ideal for large datasets)
    const where: Prisma.PaymentMethodWhereInput = {
      deletedAt: null,
      type: { in: ['credit_card', 'debit_card'] },
      expiresAt: { gt: new Date(), lte: thresholdDate },
    };
    const [data, total] = await Promise.all([
      this.prisma.paymentMethod.findMany({
        where,
        orderBy: { [sortBy]: sortOrder },
        skip,
        take: limit,
      }),
      this.prisma.paymentMethod.count({ where }),
    ]);
    return {
      data: await this.hydrate(data),
      pagination: this.buildPaginationMeta(page, limit, total),
    };
  }
  private filters(
    f: PaymentMethodFilters = {},
  ): Prisma.PaymentMethodWhereInput {
    return {
      deletedAt: null,
      userId: f.userId,
      isActive: f.isActive,
      isDefault: f.isDefault,
      ...(f.type
        ? {
            type: {
              in: (Array.isArray(f.type) ? f.type : [f.type]).map(
                PaymentMethodTypeMapper.toPrismaFromString,
              ),
            },
          }
        : {}),
      ...(f.isVerified === undefined
        ? {}
        : f.isVerified
          ? { AND: verifiedMethod() }
          : { NOT: verifiedMethod() }),
      ...(f.lastUsedFrom || f.lastUsedTo
        ? { lastUsedAt: { gte: f.lastUsedFrom, lte: f.lastUsedTo } }
        : {}),
      ...(f.createdFrom || f.createdTo
        ? { createdAt: { gte: f.createdFrom, lte: f.createdTo } }
        : {}),
    };
  }
  async findAll(filters: PaymentMethodFilters, pagination: PaginationParams) {
    const page = Number(pagination.page) || 1,
      limit = Number(pagination.limit) || 10,
      skip = (page - 1) * limit,
      sortBy = pagination.sortBy || 'createdAt',
      sortOrder = pagination.sortOrder || 'desc';
    const where = this.filters(filters);
    const [data, total] = await Promise.all([
      this.prisma.paymentMethod.findMany({
        where,
        skip,
        take: limit,
        orderBy: { [sortBy]: sortOrder },
      }),
      this.prisma.paymentMethod.count({ where }),
    ]);

    return {
      data: await this.hydrate(data),
      pagination: this.buildPaginationMeta(page, limit, total),
    };
  }

  async delete(id: PaymentMethodId) {
    const method = await this.findById(id);
    if (!method || method.isDefault) return false;
    method.softDelete();
    await this.update(method);
    return true;
  }
  async hardDelete(id: PaymentMethodId) {
    return this.prisma.$transaction(async (tx) => {
      const method = await tx.paymentMethod.findUnique({
        where: { id: id.getValue() },
      });
      if (!method) return false;
      if (
        method.state !== 'unverified' ||
        method.isDefault ||
        (await tx.transactionLog.count({ where: { reference: method.id } }))
      )
        throw new ConflictException('Retain financial history');
      await methodEvent(tx, method.userId, 'purged', { methodId: method.id });
      await tx.paymentMethod.delete({
        where: { id: method.id, revision: method.revision },
      });
      return true;
    });
  }
  async exists(id: PaymentMethodId): Promise<boolean> {
    const count = await this.prisma.paymentMethod.count({
      where: { id: id.getValue() },
    });
    return count > 0;
  }

  async existsDefaultForUser(userId: UserId): Promise<boolean> {
    const count = await this.prisma.paymentMethod.count({
      where: {
        userId: userId.getValue(),
        isDefault: true,
        ...usableMethod(),
      },
    });
    return count > 0;
  }

  async countByUserId(userId: UserId): Promise<number> {
    return await this.prisma.paymentMethod.count({
      where: {
        userId: userId.getValue(),
        deletedAt: null,
      },
    });
  }

  async count(filters?: PaymentMethodFilters): Promise<number> {
    return this.prisma.paymentMethod.count({ where: this.filters(filters) });
  }
  async getStatistics(
    filters?: PaymentMethodFilters,
  ): Promise<PaymentMethodStatistics> {
    const where = this.filters(filters);
    const count = (extra: Prisma.PaymentMethodWhereInput) =>
      this.prisma.paymentMethod.count({ where: { AND: [where, extra] } });
    const now = new Date();
    const [
      total,
      active,
      verified,
      expired,
      expiringSoon,
      defaultMethods,
      groups,
      failures,
    ] = await Promise.all([
      count({}),
      count({ isActive: true }),
      count(verifiedMethod(now)),
      count({ expiresAt: { lte: now } }),
      count({
        expiresAt: { gt: now, lte: new Date(now.getTime() + 30 * 86400000) },
      }),
      count({ isDefault: true, ...usableMethod(now) }),
      this.prisma.paymentMethod.groupBy({ where, by: ['type'], _count: true }),
      this.prisma.paymentMethod.aggregate({
        where,
        _sum: { failedAttempts: true },
      }),
    ]);
    return {
      total,
      byType: Object.fromEntries(groups.map((g) => [g.type, g._count])),
      byStatus: {
        active,
        inactive: total - active,
        verified,
        unverified: total - verified,
        deleted: 0,
      },
      totalFailedAttempts: failures._sum.failedAttempts ?? 0,
      expiringSoon,
      expired,
      defaultMethods,
    };
  }
  async unsetAllDefaultsForUser(userId: UserId): Promise<void> {
    await this.prisma.paymentMethod.updateMany({
      where: {
        userId: userId.getValue(),
        isDefault: true,
      },
      data: {
        isDefault: false,
      },
    });
  }

  // ============================================
  // MAPPING METHODS
  // ============================================

  private toPrisma(paymentMethod: PaymentMethod): any {
    const detailsJson = PaymentMethodDetailsFactory.toJSON(
      paymentMethod.details,
    );

    // Store extra fields in the details JSON since Prisma schema is minimal
    const enrichedDetails = {
      ...detailsJson,
      nickname: paymentMethod.nickname?.getValue(),
    };

    return {
      id: paymentMethod.id.getValue(),
      userId: paymentMethod.userId.getValue(),
      type: paymentMethod.type.getValue(),
      details: enrichedDetails,
      expiresAt:
        detailsJson.type === 'card'
          ? expiry(
              (detailsJson.data as { expiryMonth?: string }).expiryMonth,
              (detailsJson.data as { expiryYear?: string }).expiryYear,
            )
          : null,
      failedAttempts: paymentMethod.failedAttempts,
      lastUsedAt: paymentMethod.lastUsedAt,
      isDefault: paymentMethod.isDefault,
      isActive: paymentMethod.isActive,
      createdAt: paymentMethod.createdAt,
      updatedAt: paymentMethod.updatedAt,
      deletedAt: paymentMethod.deletedAt || null,
    };
  }

  private toDomain(
    prisma: PrismaPaymentMethod,
    isVerified = false,
  ): PaymentMethod {
    const type = PaymentMethodType.create(prisma.type);
    const detailsJson = prisma.details as {
      data?: unknown;
      nickname?: string;
    } | null;
    let details;
    try {
      const fields = detailsJson?.data as Record<string, unknown> | undefined;
      for (const key of [
        'walletProvider',
        'bankName',
        'cardNumber',
        'accountNumber',
      ]) {
        if (fields?.[key] !== undefined && !displayLabel(fields[key], 64))
          throw new Error('Invalid legacy display metadata');
      }
      details = PaymentMethodDetailsFactory.create(
        prisma.type as PaymentMethodTypeEnum,
        detailsJson?.data ?? {},
      );
    } catch {
      details = PaymentMethodDetailsFactory.create(
        prisma.type as PaymentMethodTypeEnum,
        {},
      );
      isVerified = false;
    }
    const nickname = displayLabel(detailsJson?.nickname)
      ? PaymentNickname.create(detailsJson.nickname)
      : undefined;
    const { failedAttempts } = prisma,
      lastUsedAt = prisma.lastUsedAt ?? undefined;
    const entity = PaymentMethod.reconstitute({
      id: PaymentMethodId.create(prisma.id),
      userId: UserId.create(prisma.userId),
      type,
      details,
      nickname,
      isDefault: prisma.isDefault && isVerified,
      verificationState:
        prisma.expiresAt && prisma.expiresAt <= new Date()
          ? 'expired'
          : prisma.state === 'verified' && !isVerified
            ? 'review'
            : prisma.state,
      isVerified,
      isActive: prisma.isActive,
      lastUsedAt,
      failedAttempts,
      createdAt: prisma.createdAt,
      updatedAt: prisma.updatedAt || prisma.createdAt,
      deletedAt: prisma.deletedAt || undefined,
    });
    this.versions.set(entity, prisma);
    return entity;
  }

  private buildPaginationMeta(
    page: number,
    limit: number,
    total: number,
  ): PaginationMeta {
    const totalPages = Math.ceil(total / limit);

    return {
      page,
      limit,
      total,
      totalPages,
      hasNext: page < totalPages,
      hasPrevious: page > 1,
    };
  }
}
