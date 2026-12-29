import { publicRoute } from './public-routes';
import { ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuthGuard } from '@nestjs/passport';
import { IS_PUBLIC_KEY } from './decorators/public.decorator';
import { Onboarding } from './decorators/onboarding.decorator';
import type { RequestPrincipal } from './types/authenticated-user.types';

@Injectable()
export class JwtAuthGuard extends AuthGuard('jwt') {
  constructor(private readonly reflector: Reflector) {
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
    const onboarding = this.reflector.get(Onboarding, handler);
    return (
      user.status === 'active' ||
      (user.status === 'pending' && !!onboarding) ||
      (user.status === 'unlinked' && onboarding === 'first-login')
    );
  }
}
