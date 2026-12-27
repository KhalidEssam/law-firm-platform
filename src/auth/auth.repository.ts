// src/core/domain/auth/auth.repository.ts
import { Auth } from './auth.entity';

export interface IAuthRepository {
  findByExternalId(externalId: string): Promise<Auth | null>;
}
