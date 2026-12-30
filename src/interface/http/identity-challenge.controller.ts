import { Role } from '../../authorization/catalog';
import { sessionMode } from '../../auth/sessions/session.config';
import { AuthProvider } from '@prisma/client';
import {
  Body,
  Controller,
  Delete,
  Get,
  ForbiddenException,
  Header,
  HttpCode,
  Param,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import {
  Equals,
  IsEnum,
  IsNotEmpty,
  IsString,
  MaxLength,
} from 'class-validator';
import { CurrentIdentitySession } from '../../auth/decorators/identity-session.decorator';
import { Public } from '../../auth/decorators/public.decorator';
import { Roles } from '../../auth/roles.decorator';
import {
  CHALLENGE_TTL,
  type IdentitySession,
} from '../../core/application/auth/ports/identity-challenge.port';
import { IdentityChallengeUseCase } from '../../core/application/auth/use-cases/identity-challenge.use-case';

class LinkIdentityDto {
  @IsEnum(AuthProvider)
  provider: AuthProvider;
}

class ConfirmIdentityLinkDto {
  @Equals('link')
  intent: string;
}

class ConfirmRelinkDto {
  @Equals('relink')
  intent: string;

  @Equals(sessionMode ? 'target_firm' : 'all_apps')
  sessionScope: string;
}

class UnlinkChallengeDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  proofIdentityId: string;
}

const cookie = '__Host-identity-verification';
const cookieOptions = {
  httpOnly: true,
  secure: true,
  sameSite: 'lax',
  path: '/',
} as const;

@Controller()
export class IdentityChallengeController {
  constructor(private readonly challenges: IdentityChallengeUseCase) {}

  @Get('users/me/identities/revoked')
  @Roles(Role.USER)
  @Header('Cache-Control', 'no-store')
  revoked(@CurrentIdentitySession() actor: IdentitySession) {
    return this.challenges.listRevoked(actor);
  }

  @Post('users/me/identities/:identityId/relink')
  @Roles(Role.USER)
  @Header('Cache-Control', 'no-store')
  async relink(
    @CurrentIdentitySession() actor: IdentitySession,
    @Param('identityId') id: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { browserSecret, response } = await this.challenges.begin(actor, id, {
      operation: 'relink',
    });
    res.cookie(cookie, browserSecret, {
      ...cookieOptions,
      maxAge: CHALLENGE_TTL,
    });
    return response;
  }

  @Post('users/me/identity-challenges/:id/confirm-relink')
  @Roles(Role.USER)
  @Header('Cache-Control', 'no-store')
  confirmRelink(
    @CurrentIdentitySession() actor: IdentitySession,
    @Param('id') id: string,
    @Body() _body: ConfirmRelinkDto,
  ) {
    return this.challenges.confirmRelink(actor, id);
  }

  @Post('users/me/identities/link')
  @Roles(Role.USER)
  @Header('Cache-Control', 'no-store')
  async link(
    @CurrentIdentitySession() actor: IdentitySession,
    @Body() body: LinkIdentityDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { browserSecret, response } = await this.challenges.begin(
      actor,
      null,
      { operation: 'link', provider: body.provider },
    );
    res.cookie(cookie, browserSecret, {
      ...cookieOptions,
      maxAge: CHALLENGE_TTL,
    });
    return response;
  }

  @Post('users/me/identity-challenges/:id/verify-provider')
  @Roles(Role.USER)
  @Header('Cache-Control', 'no-store')
  async verifyProvider(
    @CurrentIdentitySession() actor: IdentitySession,
    @Param('id') id: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { browserSecret, response } = await this.challenges.startCandidate(
      actor,
      id,
    );
    res.cookie(cookie, browserSecret, {
      ...cookieOptions,
      maxAge: CHALLENGE_TTL,
    });
    return response;
  }

  @Post('users/me/identity-challenges/:id/confirm')
  @Roles(Role.USER)
  @Header('Cache-Control', 'no-store')
  confirm(
    @CurrentIdentitySession() actor: IdentitySession,
    @Param('id') id: string,
    @Body() _body: ConfirmIdentityLinkDto,
  ) {
    return this.challenges.confirmLink(actor, id);
  }

  @Post('users/me/identities/:identityId/unlink-challenge')
  @Roles(Role.USER)
  @Header('Cache-Control', 'no-store')
  async unlink(
    @CurrentIdentitySession() actor: IdentitySession,
    @Param('identityId') id: string,
    @Body() body: UnlinkChallengeDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { browserSecret, response } = await this.challenges.begin(actor, id, {
      operation: 'unlink',
      proofIdentityId: body.proofIdentityId,
    });
    res.cookie(cookie, browserSecret, {
      ...cookieOptions,
      maxAge: CHALLENGE_TTL,
    });
    return response;
  }

  @Post('users/me/identities/:identityId/primary-challenge')
  @Roles(Role.USER)
  @Header('Cache-Control', 'no-store')
  async primary(
    @CurrentIdentitySession() actor: IdentitySession,
    @Param('identityId') id: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { browserSecret, response } = await this.challenges.begin(actor, id, {
      operation: 'set_primary',
    });
    res.cookie(cookie, browserSecret, {
      ...cookieOptions,
      maxAge: CHALLENGE_TTL,
    });
    return response;
  }

  @Get('users/me/identity-challenges/:id')
  @Roles(Role.USER)
  @Header('Cache-Control', 'no-store')
  status(
    @CurrentIdentitySession() actor: IdentitySession,
    @Param('id') id: string,
  ) {
    return this.challenges.status(actor, id);
  }

  @Delete('users/me/identity-challenges/:id')
  @Roles(Role.USER)
  @HttpCode(204)
  cancel(
    @CurrentIdentitySession() actor: IdentitySession,
    @Param('id') id: string,
  ) {
    return this.challenges.cancel(actor, id);
  }

  @Get('auth/identity/return')
  @Public()
  @Header('Cache-Control', 'no-store')
  @Header('Referrer-Policy', 'no-referrer')
  @Header('Content-Type', 'text/html; charset=utf-8')
  verificationReturn() {
    return '<!doctype html><html lang="en"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Login verification</title><main><h1>Return to login settings</h1><p>Close this tab and check verification status in the original window. No login change is made here.</p></main></html>';
  }

  // No bearer token in the browser redirect. State and the secure cookie are
  // both mandatory. Only a subsequent authenticated request can change a link.
  @Get('auth/identity/callback')
  @Public()
  @Header('Cache-Control', 'no-store')
  @Header('Referrer-Policy', 'no-referrer')
  async callback(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const cookies = (req.headers.cookie ?? '')
      .split(';')
      .map((v) => v.trim())
      .filter((v) => v.startsWith(cookie + '='));
    const secret =
      cookies.length === 1 ? cookies[0].slice(cookie.length + 1) : undefined;
    const { state, code, error } = req.query;
    const browser = req.headers.accept?.includes('text/html');
    try {
      await this.challenges.callback(
        typeof state === 'string' ? state : undefined,
        error === undefined && typeof code === 'string' ? code : undefined,
        secret,
      );
      res.clearCookie(cookie, cookieOptions);
    } catch (failure) {
      if (!browser || !(failure instanceof ForbiddenException)) throw failure;
    }
    // Only the original authenticated client can learn the actual result.
    if (browser) {
      res.status(303).setHeader('Location', '/auth/identity/return');
      return;
    }
    return {
      message:
        'Verification successful. Return to the original session to continue.',
    };
  }
}
