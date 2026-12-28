// ============================================
// ROUTING RULE REPOSITORY INTERFACE (DOMAIN PORT)
// src/core/domain/routing/ports/routing-rule.repository.ts
// ============================================

import { RoutingRule } from '../entities/routing-rule.entity';
import { RequestType } from '../value-objects/request-type.vo';

/**
 * Filter options for querying routing rules
 */
export interface RoutingRuleFilters {
  requestType?: RequestType | string;
  isActive?: boolean;
  search?: string;
}

/**
 * Pagination options
 */
export interface PaginationOptions {
  limit?: number;
  offset?: number;
}

/**
 * Paginated result
 */
export interface PaginatedResult<T> {
  data: T[];
  total: number;
  limit: number;
  offset: number;
}
export type RuleChange = 'update' | 'activate' | 'deactivate';
export interface IRoutingRuleRepository {
  transaction<T>(work: () => Promise<T>): Promise<T>;
  create(rule: RoutingRule, actorId: string): Promise<RoutingRule>;
  update(
    rule: RoutingRule,
    actorId: string,
    action: RuleChange,
  ): Promise<RoutingRule>;
  delete(rule: RoutingRule, actorId: string): Promise<void>;
  findById(id: string): Promise<RoutingRule | null>;
  findAll(
    filters: RoutingRuleFilters,
    pagination: PaginationOptions,
  ): Promise<PaginatedResult<RoutingRule>>;
  findActiveByRequestType(type: RequestType): Promise<RoutingRule[]>;
  statistics(): Promise<{
    totalRules: number;
    activeRules: number;
    rulesByRequestType: Record<string, number>;
    rulesByStrategy: Record<string, number>;
  }>;
  lockRule(rule: RoutingRule): Promise<string | null>;
  advance(rule: RoutingRule, providerId: string): Promise<void>;
}
export const ROUTING_RULE_REPOSITORY = Symbol('ROUTING_RULE_REPOSITORY');
