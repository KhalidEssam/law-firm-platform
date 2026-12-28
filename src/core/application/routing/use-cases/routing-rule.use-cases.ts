import {
  Injectable,
  Inject,
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { type AuthorizationActor } from '../../auth/authorization-actor';
import { requireRouting } from '../routing-access.policy';
import {
  type IRoutingRuleRepository,
  ROUTING_RULE_REPOSITORY,
} from '../ports/routing-rule.repository';
import {
  type IRoutingDataProvider,
  ROUTING_DATA_PROVIDER,
} from '../ports/routing-data-provider';
import { RoutingRule } from '../../../domain/routing/entities/routing-rule.entity';
import { RoutingStrategy } from '../../../domain/routing/value-objects/routing-strategy.vo';
import {
  CreateRoutingRuleDto,
  UpdateRoutingRuleDto,
  FilterRoutingRulesDto,
  TestRoutingRuleDto,
} from '../dto/routing-rule.dto';

async function load(
  repo: IRoutingRuleRepository,
  id: string,
  version?: number,
) {
  const rule = await repo.findById(id);
  if (!rule) throw new NotFoundException('Routing rule not found');
  if (version !== undefined && rule.version !== version)
    throw new ConflictException('Rule changed');
  return rule;
}
function inactive(rule: RoutingRule) {
  if (rule.isActive) throw new ConflictException('Deactivate the rule first');
}

export function validateRule(rule: RoutingRule) {
  const {
    name,
    requestType,
    priority,
    conditions,
    routingStrategy,
    targetProviders: t,
  } = rule.toObject();
  // Guard the original JSON shape before transformation. A malformed legacy
  // array or scalar must never collapse to an unrestricted empty object.
  if (
    [conditions, t].some(
      (value) => !value || typeof value !== 'object' || Array.isArray(value),
    )
  )
    throw new BadRequestException('Invalid routing configuration');
  const dto = plainToInstance(CreateRoutingRuleDto, {
    name,
    requestType,
    priority,
    conditions,
    routingStrategy,
    targetProviders: t,
  });
  if (validateSync(dto, { whitelist: true, forbidNonWhitelisted: true }).length)
    throw new BadRequestException('Invalid routing configuration');
  if (
    (conditions.minAmount ?? 0) > (conditions.maxAmount ?? Infinity) ||
    conditions.categories?.some((c) =>
      conditions.excludeCategories?.some(
        (e) => e.toLowerCase() === c.toLowerCase(),
      ),
    ) ||
    t.providerIds?.some((id) => t.excludeProviderIds?.includes(id)) ||
    (routingStrategy === RoutingStrategy.SPECIALIZED &&
      !t.specializations?.length)
  )
    throw new BadRequestException('Inconsistent routing configuration');
}
@Injectable()
export class CreateRoutingRuleUseCase {
  constructor(
    @Inject(ROUTING_RULE_REPOSITORY)
    private readonly repo: IRoutingRuleRepository,
  ) {}
  execute(actor: AuthorizationActor, dto: CreateRoutingRuleDto) {
    requireRouting(actor, 'create');
    const {
      name,
      requestType,
      routingStrategy,
      conditions,
      targetProviders,
      priority,
    } = dto;
    const rule = RoutingRule.create({
      name,
      requestType,
      routingStrategy,
      conditions,
      targetProviders,
      priority,
    });
    validateRule(rule);
    return this.repo.create(rule, actor.userId);
  }
}
@Injectable()
export class UpdateRoutingRuleUseCase {
  constructor(
    @Inject(ROUTING_RULE_REPOSITORY)
    private readonly repo: IRoutingRuleRepository,
  ) {}
  async execute(
    actor: AuthorizationActor,
    id: string,
    dto: UpdateRoutingRuleDto,
  ) {
    requireRouting(actor, 'update');
    const rule = await load(this.repo, id, dto.version);
    inactive(rule);
    if (
      !dto.version ||
      !Object.entries(dto).some(
        ([key, value]) => key !== 'version' && value !== undefined,
      )
    )
      throw new BadRequestException('Missing changes or version');
    if (dto.name !== undefined) rule.updateName(dto.name);
    if (dto.requestType !== undefined) rule.updateRequestType(dto.requestType);
    if (dto.routingStrategy !== undefined)
      rule.updateRoutingStrategy(dto.routingStrategy);
    if (dto.conditions !== undefined) rule.updateConditions(dto.conditions);
    if (dto.targetProviders !== undefined)
      rule.updateTargetProviders(dto.targetProviders);
    if (dto.priority !== undefined) rule.updatePriority(dto.priority);
    validateRule(rule);
    return this.repo.update(rule, actor.userId, 'update');
  }
}
@Injectable()
export class DeleteRoutingRuleUseCase {
  constructor(
    @Inject(ROUTING_RULE_REPOSITORY)
    private readonly repo: IRoutingRuleRepository,
  ) {}
  async execute(actor: AuthorizationActor, id: string, version: number) {
    requireRouting(actor, 'delete');
    if (!version) throw new BadRequestException();
    const rule = await load(this.repo, id, version);
    inactive(rule);
    await this.repo.delete(rule, actor.userId);
  }
}
@Injectable()
export class ToggleRoutingRuleActiveUseCase {
  constructor(
    @Inject(ROUTING_RULE_REPOSITORY)
    private readonly repo: IRoutingRuleRepository,
    @Inject(ROUTING_DATA_PROVIDER) private readonly data: IRoutingDataProvider,
  ) {}
  execute(
    actor: AuthorizationActor,
    id: string,
    version: number,
    active: boolean,
  ) {
    requireRouting(actor, 'activate');
    if (!version) throw new BadRequestException();
    return this.repo.transaction(async () => {
      const rule = await load(this.repo, id, version);
      if (rule.isActive === active)
        throw new ConflictException('Rule already in requested state');
      if (active) {
        validateRule(rule);
        const targets = rule.targetProviders.getSpecificProviderIds();
        if (rule.supportsAutoAssignment() || targets.length) {
          const eligible = rule.getEligibleProviders(
            await this.data.providers(rule.requestType),
          );
          if (
            !eligible.length ||
            targets.some((id) => !eligible.some((p) => p.id === id))
          )
            throw new BadRequestException('Unavailable routing target');
        }
        rule.activate();
      } else rule.deactivate();
      return this.repo.update(
        rule,
        actor.userId,
        active ? 'activate' : 'deactivate',
      );
    });
  }
}
@Injectable()
export class GetRoutingRuleByIdUseCase {
  constructor(
    @Inject(ROUTING_RULE_REPOSITORY)
    private readonly repo: IRoutingRuleRepository,
  ) {}
  execute(actor: AuthorizationActor, id: string) {
    requireRouting(actor, 'read');
    return load(this.repo, id);
  }
}
@Injectable()
export class GetRoutingRulesUseCase {
  constructor(
    @Inject(ROUTING_RULE_REPOSITORY)
    private readonly repo: IRoutingRuleRepository,
  ) {}
  execute(actor: AuthorizationActor, dto: FilterRoutingRulesDto) {
    requireRouting(actor, 'read');
    return this.repo.findAll(
      {
        requestType: dto.requestType,
        search: dto.search,
        isActive:
          dto.isActive === undefined ? undefined : dto.isActive === 'true',
      },
      { limit: dto.limit, offset: dto.offset },
    );
  }
}
@Injectable()
export class TestRoutingRuleUseCase {
  constructor(
    @Inject(ROUTING_RULE_REPOSITORY)
    private readonly repo: IRoutingRuleRepository,
  ) {}
  async execute(actor: AuthorizationActor, dto: TestRoutingRuleDto) {
    requireRouting(actor, 'test');
    const rules = await this.repo.findActiveByRequestType(dto.requestType);
    const allEvaluatedRules = rules.map((rule) => {
      validateRule(rule);
      const matched = rule.matchesRequest(dto);
      return {
        rule,
        matched,
        reason: matched ? 'All conditions matched' : 'Conditions did not match',
      };
    });
    return {
      matchingRule: allEvaluatedRules.find((r) => r.matched)?.rule,
      allEvaluatedRules,
    };
  }
}
