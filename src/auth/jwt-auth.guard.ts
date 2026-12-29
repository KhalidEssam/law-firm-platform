import { PERMISSIONS_KEY } from './permissions.decorator';
import { publicRoute } from './public-routes';
import { LocalGrants } from './decorators/local-grants.decorator';
import {
  IDENTITY_RESOLVER,
  type IdentityResolver,
} from '../core/application/auth/ports/identity-resolver.port';
import { intersectGrants } from '../core/application/auth/use-cases/resolve-authenticated-user.use-case';
import { ExecutionContext, Inject, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuthGuard } from '@nestjs/passport';
import { IS_PUBLIC_KEY } from './decorators/public.decorator';
import { Onboarding } from './decorators/onboarding.decorator';
import type { RequestPrincipal } from './types/authenticated-user.types';

@Injectable()
export class JwtAuthGuard extends AuthGuard('jwt') {
  constructor(
    private readonly reflector: Reflector,
    @Inject(IDENTITY_RESOLVER) private readonly identities: IdentityResolver,
  ) {
    super();
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const handler = context.getHandler();
    if (
      this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
        handler,
        context.getClass(),
      ])
    )
      return !!publicRoute(context.getClass(), handler);

    if (!(await super.canActivate(context))) return false;
    const request = context
      .switchToHttp()
      .getRequest<{ user: RequestPrincipal }>();
    const { user } = request;
    if (
      user.status === 'active' &&
      (this.reflector.get(LocalGrants, context.getClass()) ||
        this.reflector.getAllAndOverride<string[]>(PERMISSIONS_KEY, [
          handler,
          context.getClass(),
        ])?.length)
    ) {
      const local = intersectGrants(
        user,
        await this.identities.activeGrants(user.userId),
      );
      if (!local.roles.length) return false;
      request.user = { ...user, ...local };
    }
    const onboarding = this.reflector.get(Onboarding, handler);
    return (
      user.status === 'active' ||
      (user.status === 'pending' && !!onboarding) ||
      (user.status === 'unlinked' && onboarding === 'first-login')
    );
  }
}
