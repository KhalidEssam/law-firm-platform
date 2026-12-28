import { Injectable } from '@nestjs/common';
import type { AuthorizationActor } from '../../auth/authorization-actor';
import type * as inputs from '../litigation.dtos';
import { LitigationAccessPolicy } from '../litigation-access.policy';

@Injectable()
export class CreateLitigationCaseUseCase {
  constructor(private readonly access: LitigationAccessPolicy) {}

  execute(actor: AuthorizationActor, dto: inputs.CreateCaseDto) {
    return this.access.create(actor, dto);
  }
}

@Injectable()
export class UpdateLitigationCaseUseCase {
  constructor(private readonly access: LitigationAccessPolicy) {}

  execute(actor: AuthorizationActor, id: string, dto: inputs.UpdateCaseDto) {
    return this.access.change(actor, id, { action: 'edit', input: dto });
  }
}

@Injectable()
export class GetMyCasesUseCase {
  constructor(private readonly access: LitigationAccessPolicy) {}

  execute(actor: AuthorizationActor, dto: inputs.CaseQuery) {
    return this.access.list(actor, 'mine', dto);
  }
}

@Injectable()
export class AcceptQuoteUseCase {
  constructor(private readonly access: LitigationAccessPolicy) {}

  execute(actor: AuthorizationActor, id: string, dto: inputs.AcceptQuoteDto) {
    return this.access.change(actor, id, {
      action: 'accept',
      version: dto.quoteVersion,
    });
  }
}

@Injectable()
export class CancelCaseUseCase {
  constructor(private readonly access: LitigationAccessPolicy) {}

  execute(actor: AuthorizationActor, id: string, dto: inputs.ReasonDto) {
    return this.access.change(actor, id, {
      action: 'cancel',
      reason: dto.reason,
    });
  }
}

@Injectable()
export class GetProviderCasesUseCase {
  constructor(private readonly access: LitigationAccessPolicy) {}

  execute(actor: AuthorizationActor, dto: inputs.CaseQuery) {
    return this.access.list(actor, 'assigned', dto);
  }
}

@Injectable()
export class SendQuoteUseCase {
  constructor(private readonly access: LitigationAccessPolicy) {}

  execute(actor: AuthorizationActor, id: string, dto: inputs.SendQuoteDto) {
    return this.access.change(actor, id, { action: 'quote', input: dto });
  }
}

@Injectable()
export class ListLitigationCasesUseCase {
  constructor(private readonly access: LitigationAccessPolicy) {}

  execute(actor: AuthorizationActor, dto: inputs.CaseQuery) {
    return this.access.list(actor, 'list', dto);
  }
}

@Injectable()
export class AssignProviderUseCase {
  constructor(private readonly access: LitigationAccessPolicy) {}
  routingContext(actor: AuthorizationActor, id: string) {
    return this.access.routingContext(actor, id);
  }
  execute(
    actor: AuthorizationActor,
    id: string,
    target: string,
    reassign = false,
    reason?: string,
  ) {
    return this.access.change(actor, id, {
      action: reassign ? 'reassign' : 'assign',
      target,
      reason,
    });
  }
}

@Injectable()
export class MarkAsPaidUseCase {
  constructor(private readonly access: LitigationAccessPolicy) {}

  execute(actor: AuthorizationActor, id: string, dto: inputs.PaidDto) {
    return this.access.change(actor, id, { action: 'pay', input: dto });
  }
}

@Injectable()
export class ActivateCaseUseCase {
  constructor(private readonly access: LitigationAccessPolicy) {}

  execute(actor: AuthorizationActor, id: string) {
    return this.access.change(actor, id, { action: 'activate' });
  }
}

@Injectable()
export class CloseCaseUseCase {
  constructor(private readonly access: LitigationAccessPolicy) {}

  execute(actor: AuthorizationActor, id: string, dto: inputs.ReasonDto) {
    return this.access.change(actor, id, {
      action: 'close',
      reason: dto.reason,
    });
  }
}

@Injectable()
export class ProcessRefundUseCase {
  constructor(private readonly access: LitigationAccessPolicy) {}

  execute(actor: AuthorizationActor, id: string, dto: inputs.RefundDto) {
    return this.access.change(actor, id, {
      action: 'refund',
      reference: dto.refundReference,
    });
  }
}

@Injectable()
export class DeleteLitigationCaseUseCase {
  constructor(private readonly access: LitigationAccessPolicy) {}

  execute(actor: AuthorizationActor, id: string) {
    return this.access.change(actor, id, { action: 'delete' });
  }
}

@Injectable()
export class GetLitigationStatisticsUseCase {
  constructor(private readonly access: LitigationAccessPolicy) {}

  execute(actor: AuthorizationActor, dto: inputs.CaseQuery) {
    return this.access.statistics(actor, dto);
  }
}

@Injectable()
export class GetLitigationCaseUseCase {
  constructor(private readonly access: LitigationAccessPolicy) {}

  execute(actor: AuthorizationActor, id: string) {
    return this.access.get(actor, id);
  }
}
