import { publicRoute } from './public-routes';
import {
  ExecutionContext,
  Injectable,
  Optional,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request } from 'express';
import { ApplicationSessions } from './sessions/application-sessions';
import { SessionsController } from './sessions/sessions.controller';
import { SubmissionController } from './sessions/legal-submissions';
import { MutationController } from './sessions/customer-mutations';
import { CustomerController } from './sessions/customer-workspace';
import { CustomerOnboardingController } from './onboarding/onboarding.controller';
import { SessionTraffic } from './sessions/session-traffic';
import {
  sessionMode,
  enrollmentMode,
  submissionMode,
} from './sessions/session.config';
import { Reflector } from '@nestjs/core';
import { AuthGuard } from '@nestjs/passport';
import { IS_PUBLIC_KEY } from './decorators/public.decorator';
import { Onboarding } from './decorators/onboarding.decorator';
import type { RequestPrincipal } from './types/authenticated-user.types';

@Injectable()
export class JwtAuthGuard extends AuthGuard('jwt') {
  private readonly traffic = new SessionTraffic();
  constructor(
    private readonly reflector: Reflector,
    @Optional() private readonly sessions?: ApplicationSessions,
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

    const request = context
      .switchToHttp()
      .getRequest<
        Request & { user: RequestPrincipal; applicationSessionId?: string }
      >();
    if (sessionMode) {
      if (!this.sessions) throw new UnauthorizedException();
      const sessionRoute =
        context.getClass() === SessionsController ||
        context.getClass() === CustomerController ||
        context.getClass() === MutationController ||
        context.getClass() === SubmissionController;
      if (
        enrollmentMode &&
        context.getClass() === CustomerOnboardingController
      ) {
        this.sessions.checkCaller(request.headers['x-session-bff']);
        this.traffic.client(
          'enrollment:' + handler.name,
          request.headers['x-session-client'],
        );
        await this.sessions.sharedLimit(
          'enrollment:' + handler.name,
          request.headers['x-session-client'],
        );
        // Each operation authenticates and consumes the restricted credential
        // under the same database lock as its state transition.
        return true;
      }
      const token = /^Bearer (tf1_[A-Za-z0-9_-]{43})$/.exec(
        request.headers.authorization ?? '',
      )?.[1];
      // The local submission credential is scoped to the self-service controllers.
      if (submissionMode && token && !sessionRoute)
        throw new UnauthorizedException();
      if (sessionRoute || token) {
        this.sessions.checkCaller(request.headers['x-session-bff']);
        if (sessionRoute) {
          this.traffic.client(
            handler.name,
            request.headers['x-session-client'],
          );
          if (enrollmentMode)
            await this.sessions.sharedLimit(
              handler.name,
              request.headers['x-session-client'],
            );
        }
        if (
          sessionRoute &&
          (handler === SessionsController.prototype.start ||
            handler === SessionsController.prototype.callback)
        ) {
          if (request.headers.authorization) throw new UnauthorizedException();
          return true;
        }
        if (!token) throw new UnauthorizedException();
        const { actor, id } = await this.sessions.authenticate(token);
        if (sessionRoute)
          this.traffic.authenticated(handler.name, id, actor.userId);
        request.applicationSessionId = id;
        request.user = actor;
        return true;
      }
    }
    if (!(await super.canActivate(context))) return false;
    if (sessionMode && request.user.kind !== 'service')
      throw new UnauthorizedException();
    const { user } = request;
    const onboarding = this.reflector.get(Onboarding, handler);
    return (
      user.status === 'active' ||
      (user.status === 'pending' && !!onboarding) ||
      (user.status === 'unlinked' && onboarding === 'first-login')
    );
  }
}
