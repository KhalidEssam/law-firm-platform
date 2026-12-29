import { Injectable } from '@nestjs/common';
import { type IRoleProvider } from '../../../auth/role.provider';
import { Auth0Service } from './auth0.service';

@Injectable()
export class Auth0RoleProvider implements IRoleProvider {
  constructor(private readonly service: Auth0Service) {}
  getRoleById(id: string) {
    return this.service.getRoleById(id);
  }
  getRoleByName(name: string) {
    return this.service.getRoleByName(name);
  }
  getUserRoles(subject: string) {
    return this.service.getUserRoles(subject);
  }
  assignRole(subject: string, id: string) {
    return this.service.assignRole(subject, id);
  }
  removeRole(subject: string, id: string) {
    return this.service.removeRole(subject, id);
  }
}
