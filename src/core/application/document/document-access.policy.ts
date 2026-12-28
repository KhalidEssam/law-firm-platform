import {
  NotFoundException,
  BadRequestException,
  ForbiddenException,
} from '@nestjs/common';
import { isUUID } from 'class-validator';
import { randomUUID } from 'node:crypto';
import {
  requireActiveActor,
  requirePermission,
  type AuthorizationActor,
} from '../auth/authorization-actor';
import { DocumentRequestType } from '../../domain/document/value-objects/document.vo';

const parentKeys = [
  'consultationId',
  'legalOpinionId',
  'litigationCaseId',
  'supportTicketId',
  'serviceRequestId',
] as const;
type ParentKey = (typeof parentKeys)[number];
export type DocumentAction = 'delete' | 'restore';
export type LifecycleCommand = {
  actor: AuthorizationActor;
  correlationId: string;
} & (
  | { action: DocumentAction; documentId: string; serviceRequestId?: string }
  | { action: 'delete-bulk'; serviceRequestId: string }
);
export const DOCUMENT_LIFECYCLE = Symbol('DocumentLifecycle');
export interface DocumentLifecycle {
  change(command: LifecycleCommand): Promise<number>;
}

export function documentAudit(action: DocumentAction, correlationId: string) {
  return {
    correlationId,
    from: action === 'restore' ? 'deleted' : 'active',
    to: action === 'restore' ? 'active' : 'deleted',
  };
}

export class DocumentAccessPolicy {
  static seconds(value: unknown) {
    if (value === undefined) return 300;
    if (typeof value !== 'string' || !/^([3-9]\d|[1-5]\d{2}|600)$/.test(value))
      throw new BadRequestException('Expected 30 to 600 seconds');
    return Number(value);
  }
  static self(actor: AuthorizationActor, id: string) {
    requireActiveActor(actor);
    if (this.id(id) !== actor.userId) throw new NotFoundException();
  }
  static correlation(value?: string) {
    return value && isUUID(value) ? value : randomUUID();
  }
  static id(value: string) {
    if (typeof value !== 'string' || !isUUID(value))
      throw new BadRequestException('Expected a UUID');
    return value;
  }
  static empty(input: unknown) {
    if (
      input !== undefined &&
      (!input ||
        typeof input !== 'object' ||
        Array.isArray(input) ||
        Object.keys(input).length)
    )
      throw new BadRequestException('Unexpected document operation parameters');
  }
  static parent(
    query: Record<string, unknown>,
  ): { key: ParentKey; id: string } | undefined {
    if (!query || typeof query !== 'object' || Array.isArray(query))
      throw new BadRequestException();
    const keys = Object.keys(query);
    if (!keys.length) return;
    const key = parentKeys.find((k) => k === keys[0]);
    if (keys.length !== 1 || !key || typeof query[key] !== 'string')
      throw new BadRequestException('Expected one document parent');
    return { key, id: this.id(query[key]) };
  }
  static bulk(type: string, id: string) {
    if (!Object.values(DocumentRequestType).some((t) => t === type))
      throw new BadRequestException('Unknown document parent');
    this.id(id);
    if (type !== DocumentRequestType.SERVICE_REQUEST)
      throw new ForbiddenException();
    return id;
  }
  static authorize(command: LifecycleCommand) {
    const { actor, action, serviceRequestId } = command;
    requireActiveActor(actor);
    if (
      !['delete', 'restore', 'delete-bulk'].includes(action) ||
      'hardDelete' in command ||
      'purge' in command
    )
      throw new BadRequestException();
    if (action === 'delete-bulk') this.id(serviceRequestId);
    else this.id(command.documentId);
    if (serviceRequestId !== undefined) {
      this.id(serviceRequestId);
      requirePermission(actor, ['admin'], 'service:manage-documents');
      requirePermission(actor, ['admin'], 'documents:' + action);
      return {
        role: 'admin',
        required: ['documents:' + action, 'service:manage-documents'],
      };
    }
    const own = 'documents:' + action + '-own';
    if (actor.roles.includes('user') && actor.permissions.includes(own)) {
      requirePermission(actor, ['user'], own);
      return { role: 'user', required: [own] };
    }
    requirePermission(actor, ['admin'], 'documents:' + action);
    return { role: 'admin', required: ['documents:' + action] };
  }
}
