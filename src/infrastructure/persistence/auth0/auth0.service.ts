import { managementConfig } from '../../../config/auth0';
import { Injectable } from '@nestjs/common';

export interface Auth0Role {
  id: string;
  name: string;
  description?: string;
}

export interface Auth0User {
  user_id: string;
  email: string;
  name?: string;
  nickname?: string;
  picture?: string;
}

@Injectable()
export class Auth0Service {
  private cached?: { value: string; until: number };
  private pending?: Promise<string>;
  private settings?: ReturnType<typeof managementConfig>;

  private get config() {
    return (this.settings ??= managementConfig());
  }
  private get domain() {
    return this.config.issuer.slice(0, -1);
  }

  private async request(url: string, init: RequestInit) {
    const read = !init.method || init.method === 'GET';
    try {
      for (let attempt = 0; attempt < 2; attempt++) {
        const response = await fetch(url, {
          ...init,
          redirect: 'error',
          signal: AbortSignal.timeout(5000),
        });
        if (!read || attempt || ![502, 503, 504].includes(response.status))
          return response;
        await response.body?.cancel();
      }
    } catch {
      /* Never include upstream bodies, URLs or credentials. */
    }
    throw new Error('Management API unavailable');
  }

  private async json<T>(response: Response): Promise<T> {
    try {
      return (await response.json()) as T;
    } catch {
      throw new Error('Invalid Management API response');
    }
  }

  private async getToken(): Promise<string> {
    if (this.cached && Date.now() < this.cached.until) return this.cached.value;
    return (this.pending ??= this.renew().finally(() => {
      this.pending = undefined;
    }));
  }

  private async renew() {
    const { issuer, clientId, clientSecret, audience } = this.config;
    const start = Date.now();
    const response = await this.request(issuer + 'oauth/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        client_id: clientId,
        client_secret: clientSecret,
        audience,
        grant_type: 'client_credentials',
      }),
    });
    if (!response.ok) throw new Error('Management API authentication failed');
    const data = await this.json<{ access_token: string; expires_in: number }>(
      response,
    );
    if (
      typeof data?.access_token !== 'string' ||
      !data.access_token.trim() ||
      !Number.isSafeInteger(data.expires_in) ||
      data.expires_in <= 0
    )
      throw new Error('Invalid Management API token response');
    this.cached = {
      value: data.access_token,
      until: start + (Math.min(data.expires_in, 86400) - 60) * 1000,
    };
    return data.access_token;
  }

  /**
   * Get all roles from Auth0
   */
  async getRoles(): Promise<Auth0Role[]> {
    return this.rolePages('/roles');
  }

  /**
   * Get a specific role by ID from Auth0
   */
  async getRoleById(roleId: string): Promise<Auth0Role | null> {
    const token = await this.getToken();
    const res = await this.request(
      `${this.domain}/api/v2/roles/${encodeURIComponent(roleId)}`,
      {
        headers: { Authorization: `Bearer ${token}` },
      },
    );

    if (res.status === 404) {
      return null;
    }

    if (!res.ok) throw new Error('Management API request failed');

    return this.json(res);
  }

  /**
   * Find a role by name in Auth0
   */
  async getRoleByName(roleName: string): Promise<Auth0Role | null> {
    const roles = await this.getRoles();
    return roles.find((r) => r.name === roleName) || null;
  }

  /**
   * Get all roles assigned to a user in Auth0
   */
  async getUserRoles(auth0UserId: string): Promise<Auth0Role[]> {
    return this.rolePages(
      '/users/' + encodeURIComponent(auth0UserId) + '/roles',
    );
  }

  private async rolePages(path: string): Promise<Auth0Role[]> {
    const token = await this.getToken();
    const rows: Auth0Role[] = [];
    const seen = new Set<string>();
    let expected: number | undefined;
    for (let page = 0; page < 100; page++) {
      const response = await this.request(
        this.domain +
          '/api/v2' +
          path +
          '?page=' +
          page +
          '&per_page=50&include_totals=true',
        {
          headers: { Authorization: 'Bearer ' + token },
        },
      );
      if (!response.ok) throw new Error('Failed to read role page');
      const result = await this.json<{
        roles: Auth0Role[];
        start: number;
        total: number;
      }>(response);
      expected ??= result.total;
      if (
        !Array.isArray(result.roles) ||
        !Number.isSafeInteger(result.total) ||
        result.start !== rows.length ||
        result.total !== expected
      )
        throw new Error('Incomplete role page');
      for (const role of result.roles) {
        if (
          typeof role?.id !== 'string' ||
          !role.id ||
          typeof role.name !== 'string' ||
          seen.has(role.id)
        )
          throw new Error('Invalid role page');
        seen.add(role.id);
        rows.push(role);
      }
      if (rows.length === result.total) return rows;
      if (!result.roles.length || rows.length > result.total) break;
    }
    throw new Error('Incomplete role list');
  }

  /**
   * Assign a role to a user in Auth0
   */
  async assignRole(auth0UserId: string, roleId: string): Promise<void> {
    if (process.env.AUTH0_ROLE_WRITES_ENABLED !== 'true')
      throw new Error('Role delivery disabled');
    const token = await this.getToken();
    const res = await this.request(
      `${this.domain}/api/v2/users/${encodeURIComponent(auth0UserId)}/roles`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ roles: [roleId] }),
      },
    );

    if (!res.ok) throw new Error('Management API request failed');
  }

  /**
   * Assign multiple roles to a user in Auth0
   */
  async assignRoles(auth0UserId: string, roleIds: string[]): Promise<void> {
    if (process.env.AUTH0_ROLE_WRITES_ENABLED !== 'true')
      throw new Error('Role delivery disabled');
    const token = await this.getToken();
    const res = await this.request(
      `${this.domain}/api/v2/users/${encodeURIComponent(auth0UserId)}/roles`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ roles: roleIds }),
      },
    );

    if (!res.ok) throw new Error('Management API request failed');
  }

  /**
   * Remove a role from a user in Auth0
   */
  async removeRole(auth0UserId: string, roleId: string): Promise<void> {
    if (process.env.AUTH0_ROLE_WRITES_ENABLED !== 'true')
      throw new Error('Role delivery disabled');
    const token = await this.getToken();
    const res = await this.request(
      `${this.domain}/api/v2/users/${encodeURIComponent(auth0UserId)}/roles`,
      {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ roles: [roleId] }),
      },
    );

    if (!res.ok) throw new Error('Management API request failed');
  }

  /**
   * Remove multiple roles from a user in Auth0
   */
  async removeRoles(auth0UserId: string, roleIds: string[]): Promise<void> {
    if (process.env.AUTH0_ROLE_WRITES_ENABLED !== 'true')
      throw new Error('Role delivery disabled');
    const token = await this.getToken();
    const res = await this.request(
      `${this.domain}/api/v2/users/${encodeURIComponent(auth0UserId)}/roles`,
      {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ roles: roleIds }),
      },
    );

    if (!res.ok) throw new Error('Management API request failed');
  }

  /**
   * Get user by Auth0 ID
   */
  async getUser(auth0UserId: string): Promise<Auth0User | null> {
    const token = await this.getToken();
    const res = await this.request(
      `${this.domain}/api/v2/users/${encodeURIComponent(auth0UserId)}`,
      {
        headers: { Authorization: `Bearer ${token}` },
      },
    );

    if (res.status === 404) {
      return null;
    }

    if (!res.ok) throw new Error('Management API request failed');

    return this.json(res);
  }

  /**
   * Create a user in Auth0
   */
  async createUser(
    email: string,
    password: string,
    username: string,
  ): Promise<Auth0User> {
    const token = await this.getToken();
    const res = await this.request(`${this.domain}/api/v2/users`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        email,
        password,
        username,
        connection: 'Username-Password-Authentication',
      }),
    });

    if (!res.ok) throw new Error('Management API request failed');
    return this.json(res);
  }

  /**
   * Get permissions for a role in Auth0
   */
  async getRolePermissions(
    roleId: string,
  ): Promise<{ permission_name: string; description: string }[]> {
    const token = await this.getToken();
    const res = await this.request(
      `${this.domain}/api/v2/roles/${encodeURIComponent(roleId)}/permissions`,
      {
        headers: { Authorization: `Bearer ${token}` },
      },
    );

    if (!res.ok) throw new Error('Management API request failed');

    return this.json(res);
  }

  /**
   * Get all permissions for a user (direct + from roles) in Auth0
   */
  async getUserPermissions(
    auth0UserId: string,
  ): Promise<{ permission_name: string; description: string }[]> {
    const token = await this.getToken();
    const res = await this.request(
      `${this.domain}/api/v2/users/${encodeURIComponent(auth0UserId)}/permissions`,
      {
        headers: { Authorization: `Bearer ${token}` },
      },
    );

    if (!res.ok) throw new Error('Management API request failed');

    return this.json(res);
  }
}
