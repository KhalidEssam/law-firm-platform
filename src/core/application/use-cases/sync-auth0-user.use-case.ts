import { authIssuer } from '../../../config/auth0';
import {
  Injectable,
  ForbiddenException,
  BadRequestException,
} from '@nestjs/common';
import { IdentityStore } from '../auth/ports/identity-store.port';
import { User } from '../../domain/user/entities/user.entity';
import { Email } from '../../domain/user/value-objects/email.vo';
import { Username } from '../../domain/user/value-objects/username.vo';
import { providerForSubject } from '../auth/identity-provider';

export interface SyncAuth0UserCommand {
  issuer: string;
  auth0Id: string;
  email: string;
  username: string;
  fullName?: string;
  emailVerified?: boolean;
  roles?: string[]; // Roles from Auth0 JWT token
}

export interface SyncAuth0UserResult {
  user: User;
  rolesUpdated: boolean;
  rolesSynced: string[];
  isNewUser: boolean;
  isNewIdentity: boolean;
  linkedToExistingAccount: boolean;
}

@Injectable()
export class SyncAuth0UserUseCase {
  constructor(private readonly identities: IdentityStore) {}

  async execute(command: SyncAuth0UserCommand): Promise<User> {
    return (await this.executeWithRoleSync(command)).user;
  }

  // Retain the original result contract. Provisioning never imports token roles.
  async executeWithRoleSync(
    command: SyncAuth0UserCommand,
  ): Promise<SyncAuth0UserResult> {
    if (command.issuer !== authIssuer() || !command.auth0Id?.trim())
      throw new ForbiddenException();
    const existing = await this.identities.findSubject(command.auth0Id);
    if (
      existing &&
      (existing.isDeleted() || (!existing.isActive() && !existing.isPending()))
    ) {
      throw new ForbiddenException();
    }
    const user = existing ?? (await this.provision(command));
    return {
      user,
      rolesUpdated: false,
      rolesSynced: [],
      isNewUser: !existing,
      isNewIdentity: !existing,
      linkedToExistingAccount: false,
    };
  }

  private async provision(command: SyncAuth0UserCommand): Promise<User> {
    const providerUserId = command.auth0Id;
    const provider = providerForSubject(providerUserId);
    if (
      !provider ||
      !command.roles?.includes('user') ||
      command.emailVerified !== true
    )
      throw new ForbiddenException();
    let user: User;
    try {
      const email = command.email.trim().toLowerCase();
      user = User.create({
        primarySubject: providerUserId,
        email: Email.create(email),
        username: Username.create(command.username || email),
        fullName: command.fullName,
        emailVerified: command.emailVerified === true,
        mobileVerified: false,
      });
    } catch {
      throw new BadRequestException('Invalid onboarding profile');
    }
    await this.identities.createAccount(user, provider, providerUserId);
    return user;
  }
}
