import { activeIdentity } from '../../../core/application/auth/identity-policy';
import { IAuthRepository } from '../../../auth/auth.repository';
import { Auth } from '../../../auth/auth.entity';
import { PrismaService } from '../../../prisma/prisma.service'; // your Prisma service
import { Injectable } from '@nestjs/common';

@Injectable()
export class AuthRepository implements IAuthRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findByExternalId(externalId: string): Promise<Auth | null> {
    const user = await this.prisma.user.findFirst({
      where: {
        deletedAt: null,
        profileStatus: 'active',
        identities: {
          some: {
            providerUserId: externalId,
            ...activeIdentity(),
            linkedAt: null,
          },
        },
      },
      include: {
        roles: { include: { role: true } }, // ✅ include the Role object
      },
    });

    if (!user) return null;

    const roleNames = user.roles.map((r) => r.role.name); // use r.role.name

    return new Auth(user.id, externalId, user.email, roleNames);
  }
}
