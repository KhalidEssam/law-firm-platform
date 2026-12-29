export interface ExternalRole {
  id: string;
  name: string;
}
export interface IRoleProvider {
  getRoleById(id: string): Promise<ExternalRole | null>;
  getRoleByName(name: string): Promise<ExternalRole | null>;
  getUserRoles(subject: string): Promise<ExternalRole[]>;
  assignRole(subject: string, id: string): Promise<void>;
  removeRole(subject: string, id: string): Promise<void>;
}
export const ROLE_PROVIDER = Symbol('ROLE_PROVIDER');
