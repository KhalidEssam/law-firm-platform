import {
  CanActivate,
  ExecutionContext,
  Global,
  Injectable,
  Module,
  NotFoundException,
} from '@nestjs/common';
import type { Request } from 'express';
import { accountRoute, releasePolicy } from './release-policy';

@Injectable()
export class FeaturePolicy {
  readonly accounts = releasePolicy(process.env);
}
@Injectable()
export class FeatureGuard implements CanActivate {
  constructor(private readonly policy: FeaturePolicy) {}
  canActivate(context: ExecutionContext) {
    const policy = this.policy.accounts;
    if (!policy) return true;
    const req = context.switchToHttp().getRequest<Request>();
    if (!accountRoute(policy, req.method, req.originalUrl, req.body))
      throw new NotFoundException();
    return true;
  }
}
@Global()
@Module({ providers: [FeaturePolicy], exports: [FeaturePolicy] })
export class FeatureModule {}
