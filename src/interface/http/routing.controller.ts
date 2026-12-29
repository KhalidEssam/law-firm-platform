import { Permission, Role } from '../../authorization/catalog';
import {
  requireRouting,
  routingRoles,
  workloadReads,
} from '../../core/application/routing/routing-access.policy';
import { Roles } from '../../auth/roles.decorator';
import { Permissions } from '../../auth/permissions.decorator';
import { LocalGrants } from '../../auth/decorators/local-grants.decorator';
import type { AuthorizationActor } from '../../core/application/auth/authorization-actor';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
// src/interface/http/routing.controller.ts

import {
  Controller,
  Get,
  Post,
  Put,
  Delete,
  Patch,
  Body,
  Param,
  Query,
  ParseUUIDPipe,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import {
  CreateRoutingRuleUseCase,
  UpdateRoutingRuleUseCase,
  DeleteRoutingRuleUseCase,
  GetRoutingRuleByIdUseCase,
  GetRoutingRulesUseCase,
  TestRoutingRuleUseCase,
  ToggleRoutingRuleActiveUseCase,
  AutoAssignRequestUseCase,
  ReassignRequestUseCase,
  GetProviderWorkloadUseCase,
  GetRoutingStatsUseCase,
} from '../../core/application/routing/use-cases';
import {
  RuleVersionDto,
  DeleteRuleQuery,
  CreateRoutingRuleDto,
  UpdateRoutingRuleDto,
  FilterRoutingRulesDto,
  TestRoutingRuleDto,
  AutoAssignRequestDto,
  ReassignRequestDto,
} from '../../core/application/routing/dto/routing-rule.dto';
import {
  RequestType,
  getRequestTypeName,
} from '../../core/domain/routing/value-objects/request-type.vo';
import {
  RoutingStrategy,
  getStrategyDescription,
} from '../../core/domain/routing/value-objects/routing-strategy.vo';

@LocalGrants(true)
@Controller('admin/routing')
export class RoutingController {
  constructor(
    private readonly createRoutingRule: CreateRoutingRuleUseCase,
    private readonly updateRoutingRule: UpdateRoutingRuleUseCase,
    private readonly deleteRoutingRule: DeleteRoutingRuleUseCase,
    private readonly getRoutingRuleById: GetRoutingRuleByIdUseCase,
    private readonly getRoutingRules: GetRoutingRulesUseCase,
    private readonly testRoutingRule: TestRoutingRuleUseCase,
    private readonly toggleRoutingRuleActive: ToggleRoutingRuleActiveUseCase,
    private readonly autoAssignRequest: AutoAssignRequestUseCase,
    private readonly reassignRequest: ReassignRequestUseCase,
    private readonly getProviderWorkload: GetProviderWorkloadUseCase,
    private readonly getRoutingStats: GetRoutingStatsUseCase,
  ) {}

  /**
   * Create a new routing rule
   */
  @Post('rules')
  @Roles(...routingRoles)
  @Permissions(Permission.ROUTING_CREATE)
  async createRule(
    @CurrentUser() actor: AuthorizationActor,
    @Body() dto: CreateRoutingRuleDto,
  ) {
    const rule = await this.createRoutingRule.execute(actor, dto);
    return {
      message: 'Routing rule created successfully',
      rule: rule.toObject(),
    };
  }

  /**
   * Get all routing rules with optional filters
   */
  @Get('rules')
  @Roles(...routingRoles)
  @Permissions(Permission.ROUTING_READ)
  async getRules(
    @CurrentUser() actor: AuthorizationActor,
    @Query() filters: FilterRoutingRulesDto,
  ) {
    const result = await this.getRoutingRules.execute(actor, filters);
    return {
      rules: result.data.map((r) => r.toObject()),
      total: result.total,
      limit: result.limit,
      offset: result.offset,
    };
  }

  /**
   * Get a routing rule by ID
   */
  @Get('rules/:id')
  @Roles(...routingRoles)
  @Permissions(Permission.ROUTING_READ)
  async getRuleById(
    @CurrentUser() actor: AuthorizationActor,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    const rule = await this.getRoutingRuleById.execute(actor, id);
    return {
      rule: rule.toObject(),
    };
  }

  /**
   * Update a routing rule
   */
  @Put('rules/:id')
  @Roles(...routingRoles)
  @Permissions(Permission.ROUTING_UPDATE)
  async updateRule(
    @CurrentUser() actor: AuthorizationActor,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateRoutingRuleDto,
  ) {
    const rule = await this.updateRoutingRule.execute(actor, id, dto);
    return {
      message: 'Routing rule updated successfully',
      rule: rule.toObject(),
    };
  }

  /**
   * Delete a routing rule
   */
  @Delete('rules/:id')
  @Roles(Role.SYSTEM_ADMIN)
  @Permissions(Permission.ROUTING_DELETE)
  @HttpCode(HttpStatus.OK)
  async deleteRule(
    @CurrentUser() actor: AuthorizationActor,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() dto: DeleteRuleQuery,
  ) {
    await this.deleteRoutingRule.execute(actor, id, dto.version);
    return {
      message: 'Routing rule deleted successfully',
    };
  }

  /**
   * Activate a routing rule
   */
  @Patch('rules/:id/activate')
  @Roles(Role.SYSTEM_ADMIN)
  @Permissions(Permission.ROUTING_ACTIVATE)
  async activateRule(
    @CurrentUser() actor: AuthorizationActor,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RuleVersionDto,
  ) {
    const rule = await this.toggleRoutingRuleActive.execute(
      actor,
      id,
      dto.version,
      true,
    );
    return {
      message: 'Routing rule activated successfully',
      rule: rule.toObject(),
    };
  }

  /**
   * Deactivate a routing rule
   */
  @Patch('rules/:id/deactivate')
  @Roles(Role.SYSTEM_ADMIN)
  @Permissions(Permission.ROUTING_ACTIVATE)
  async deactivateRule(
    @CurrentUser() actor: AuthorizationActor,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RuleVersionDto,
  ) {
    const rule = await this.toggleRoutingRuleActive.execute(
      actor,
      id,
      dto.version,
      false,
    );
    return {
      message: 'Routing rule deactivated successfully',
      rule: rule.toObject(),
    };
  }

  /**
   * Test a routing rule against a sample request
   */
  @Post('rules/test')
  @Roles(...routingRoles)
  @Permissions(Permission.ROUTING_TEST)
  async testRule(
    @CurrentUser() actor: AuthorizationActor,
    @Body() dto: TestRoutingRuleDto,
  ) {
    const result = await this.testRoutingRule.execute(actor, dto);
    return {
      matchingRule: result.matchingRule
        ? {
            id: result.matchingRule.id,
            priority: result.matchingRule.priority,
            strategy: result.matchingRule.routingStrategy,
          }
        : null,
      evaluatedRules: result.allEvaluatedRules.map((r) => ({
        id: r.rule.id,

        priority: r.rule.priority,
        strategy: r.rule.routingStrategy,
        matched: r.matched,
        reason: r.reason,
      })),
    };
  }

  /**
   * Auto-assign a request to a provider
   */
  @Post('auto-assign')
  @Roles(...routingRoles)
  @Permissions(Permission.ROUTING_ASSIGN)
  async autoAssign(
    @CurrentUser() actor: AuthorizationActor,
    @Body() dto: AutoAssignRequestDto,
  ) {
    const result = await this.autoAssignRequest.execute(actor, dto);
    return result;
  }

  /**
   * Reassign a request to a different provider
   */
  @Post('reassign')
  @Roles(...routingRoles)
  @Permissions(Permission.ROUTING_REASSIGN)
  async reassign(
    @CurrentUser() actor: AuthorizationActor,
    @Body() dto: ReassignRequestDto,
  ) {
    const result = await this.reassignRequest.execute(actor, dto);
    return result;
  }

  /**
   * Get workload information for all providers
   */
  @Get('providers/workload')
  @Roles(...routingRoles)
  @Permissions(Permission.ROUTING_WORKLOAD, ...workloadReads)
  async getWorkload(@CurrentUser() actor: AuthorizationActor) {
    const workload = await this.getProviderWorkload.execute(actor);
    return {
      providers: workload,
      total: workload.length,
    };
  }

  /**
   * Get routing statistics
   */
  @Get('stats')
  @Roles(...routingRoles)
  @Permissions(Permission.ROUTING_STATISTICS)
  async getStats(@CurrentUser() actor: AuthorizationActor) {
    const stats = await this.getRoutingStats.execute(actor);
    return {
      stats,
    };
  }

  /**
   * Get available request types
   */
  @Get('reference/request-types')
  @Roles(...routingRoles)
  @Permissions(Permission.ROUTING_READ)
  getRequestTypes(@CurrentUser() actor: AuthorizationActor) {
    requireRouting(actor, 'read');
    return {
      requestTypes: Object.values(RequestType).map((type) => ({
        value: type,
        label: getRequestTypeName(type),
      })),
    };
  }

  /**
   * Get available routing strategies
   */
  @Get('reference/strategies')
  @Roles(...routingRoles)
  @Permissions(Permission.ROUTING_READ)
  getStrategies(@CurrentUser() actor: AuthorizationActor) {
    requireRouting(actor, 'read');
    return {
      strategies: Object.values(RoutingStrategy).map((strategy) => ({
        value: strategy,
        label: strategy
          .replace(/_/g, ' ')
          .replace(/\b\w/g, (c) => c.toUpperCase()),
        description: getStrategyDescription(strategy),
      })),
    };
  }
}
