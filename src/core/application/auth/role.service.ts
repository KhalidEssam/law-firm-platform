import { eligibleIdentity } from './identity-policy';
// src/application/auth/services/auth.role.service.ts
import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import {
  IDENTITY_RESOLVER,
  type IdentityResolver,
} from './ports/identity-resolver.port';
import { type IRoleProvider, ROLE_PROVIDER } from '../../../auth/role.provider';

@Injectable()
export class AuthRoleService {
  constructor(
    @Inject(ROLE_PROVIDER) private readonly roleProvider: IRoleProvider,
    @Inject(IDENTITY_RESOLVER) private readonly identities: IdentityResolver,
  ) {}

  async listRoles(): Promise<string[]> {
    try {
      return await this.roleProvider.getRoles();
    } catch (e) {
      throw new NotFoundException(`Failed to list roles: ${e.message}`);
    }
  }

  async assignRole(userId: string, roleId: string): Promise<void> {
    // This endpoint accepts the external Auth0 subject directly.
    const links = await this.identities.findBySubject(userId);
    if (
      links.length !== 1 ||
      !eligibleIdentity.reviewState.in.includes(links[0].reviewState) ||
      links[0].deletedAt ||
      links[0].user.deletedAt
    ) {
      throw new NotFoundException('Linked identity not found');
    }
    try {
      await this.roleProvider.assignRole(userId, roleId);
    } catch (e) {
      throw new NotFoundException(`Failed to assign role: ${e.message}`);
    }
  }
}
