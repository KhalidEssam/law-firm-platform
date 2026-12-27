// src/core/domain/auth/auth.service.ts
import { Injectable, Inject, ForbiddenException } from '@nestjs/common';
import { Auth } from './auth.entity';
import { Tokens } from './tokens.vo';
import { type IAuthRepository } from './auth.repository';

@Injectable()
export class AuthDomainService {
  constructor(
    @Inject('IAuthRepository') private readonly authRepo: IAuthRepository,
  ) {}

  async loginWithAuth0(
    externalId: string,
    _email: string,
    _roles: string[],
  ): Promise<Auth> {
    const user = await this.authRepo.findByExternalId(externalId);
    if (!user) throw new ForbiddenException();
    return user;
  }

  attachTokens(
    auth: Auth,
    tokens: Tokens,
  ): Promise<{ auth: Auth; tokens: Tokens }> {
    // optional: persist refresh tokens
    return Promise.resolve({ auth, tokens });
  }
}
