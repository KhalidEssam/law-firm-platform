import { Injectable, ConflictException } from '@nestjs/common';
import { Prisma, type RoutingRule as Row } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import {
  assignmentTransaction,
  currentAssignment,
} from '../shared/assignment-transaction';
import type {
  IRoutingRuleRepository,
  RoutingRuleFilters,
  PaginationOptions,
  RuleChange,
} from '../../../core/application/routing/ports/routing-rule.repository';
import { RoutingRule } from '../../../core/domain/routing/entities/routing-rule.entity';
import { RequestType } from '../../../core/domain/routing/value-objects/request-type.vo';
import type { RoutingConditionsData } from '../../../core/domain/routing/value-objects/routing-conditions.vo';
import type { ProviderTargetData } from '../../../core/domain/routing/value-objects/provider-target.vo';

const orderBy: Prisma.RoutingRuleOrderByWithRelationInput[] = [
  { priority: 'desc' },
  { createdAt: 'asc' },
  { id: 'asc' },
];

function mapRule(row: Row) {
  return RoutingRule.rehydrate({
    ...row,
    conditions: row.conditions as RoutingConditionsData | null,
    targetProviders: row.targetProviders as ProviderTargetData | null,
  });
}
function data(rule: RoutingRule) {
  return {
    name: rule.name,
    priority: rule.priority,
    requestType: rule.requestType,
    routingStrategy: rule.routingStrategy,
    conditions: { ...rule.conditions.toJSON() } as Prisma.InputJsonObject,
    targetProviders: {
      ...rule.targetProviders.toJSON(),
    } as Prisma.InputJsonObject,
    isActive: rule.isActive,
  };
}
@Injectable()
export class PrismaRoutingRuleRepository implements IRoutingRuleRepository {
  constructor(private readonly prisma: PrismaService) {}
  private get db() {
    return currentAssignment() ?? this.prisma;
  }
  transaction<T>(work: () => Promise<T>) {
    return assignmentTransaction(this.prisma, work);
  }
  private async checkName(rule: RoutingRule) {
    // Serializable predicate read protects against concurrent creates without
    // imposing a uniqueness migration on historical data.
    if (
      await this.db.routingRule.findFirst({
        where: { name: rule.name, id: { not: rule.id } },
        select: { id: true },
      })
    )
      throw new ConflictException('Routing rule name already exists');
  }
  private audit(
    action: RuleChange | 'create' | 'delete',
    rule: RoutingRule,
    userId: string,
  ) {
    return this.db.auditLog.create({
      data: {
        userId,
        action: 'routing.rule.' + action,
        entityId: rule.id,
        details: {
          version: rule.version,
          requestType: rule.requestType,
          isActive: rule.isActive,
        },
      },
    });
  }
  create(rule: RoutingRule, actorId: string) {
    return this.transaction(async () => {
      await this.checkName(rule);
      const saved = mapRule(
        await this.db.routingRule.create({
          data: { id: rule.id, ...data(rule), isActive: false },
        }),
      );
      await this.audit('create', saved, actorId);
      return saved;
    });
  }
  update(rule: RoutingRule, actorId: string, action: RuleChange) {
    return this.transaction(async () => {
      if (action === 'update') await this.checkName(rule);
      const result = await this.db.routingRule.updateMany({
        where: {
          id: rule.id,
          version: rule.version,
          isActive: action === 'deactivate',
        },
        data: {
          ...(action === 'update'
            ? { ...data(rule), lastAssignedProviderId: null }
            : {}),
          isActive: action === 'activate',
          version: { increment: 1 },
        },
      });
      if (!result.count) throw new ConflictException('Rule changed');
      const saved = mapRule(
        await this.db.routingRule.findUniqueOrThrow({ where: { id: rule.id } }),
      );
      await this.audit(action, saved, actorId);
      return saved;
    });
  }
  delete(rule: RoutingRule, actorId: string) {
    return this.transaction(async () => {
      const result = await this.db.routingRule.deleteMany({
        where: { id: rule.id, version: rule.version, isActive: false },
      });
      if (!result.count) throw new ConflictException('Rule changed');
      await this.audit('delete', rule, actorId);
    });
  }
  async findById(id: string) {
    const row = await this.db.routingRule.findUnique({ where: { id } });
    return row ? mapRule(row) : null;
  }
  async findAll(
    filters: RoutingRuleFilters,
    { limit = 20, offset = 0 }: PaginationOptions,
  ) {
    const where: Prisma.RoutingRuleWhereInput = {
      isActive: filters.isActive,
      requestType: filters.requestType as RequestType | undefined,
      name: filters.search
        ? { contains: filters.search, mode: 'insensitive' }
        : undefined,
    };
    const [rows, total] = await Promise.all([
      this.db.routingRule.findMany({
        where,
        orderBy,
        take: limit,
        skip: offset,
      }),
      this.db.routingRule.count({ where }),
    ]);
    return { data: rows.map(mapRule), total, limit, offset };
  }
  async findActiveByRequestType(requestType: RequestType) {
    return (
      await this.db.routingRule.findMany({
        where: { requestType, isActive: true },
        orderBy,
      })
    ).map(mapRule);
  }
  async statistics() {
    const groups = await this.db.routingRule.groupBy({
      by: ['requestType', 'routingStrategy', 'isActive'],
      _count: true,
    });
    const rulesByRequestType: Record<string, number> = {},
      rulesByStrategy: Record<string, number> = {};
    let totalRules = 0,
      activeRules = 0;
    for (const {
      requestType,
      routingStrategy,
      isActive,
      _count: n,
    } of groups) {
      totalRules += n;
      if (isActive) activeRules += n;
      rulesByRequestType[requestType] =
        (rulesByRequestType[requestType] ?? 0) + n;
      rulesByStrategy[routingStrategy] =
        (rulesByStrategy[routingStrategy] ?? 0) + n;
    }
    return { totalRules, activeRules, rulesByRequestType, rulesByStrategy };
  }
  async lockRule(rule: RoutingRule) {
    const [row] = await this.db.$queryRaw<
      { lastAssignedProviderId: string | null }[]
    >`
 SELECT "lastAssignedProviderId" FROM "RoutingRule" WHERE id=${rule.id} AND version=${rule.version} AND "isActive" FOR UPDATE`;
    if (!row) throw new ConflictException('Rule changed');
    return row.lastAssignedProviderId;
  }
  async advance(rule: RoutingRule, providerId: string) {
    await this.db.routingRule.update({
      where: { id: rule.id, version: rule.version, isActive: true },
      data: { lastAssignedProviderId: providerId },
    });
  }
}
