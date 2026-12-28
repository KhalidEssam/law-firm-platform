import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { MessageTemplate } from '../../../domain/notification/entities/message-template.entity';
import type {
  TemplateContent,
  TemplateRecord,
} from '../../../domain/notification/ports';
import {
  NotificationAccessPolicy as Access,
  type Actor,
} from '../notification-access.policy';
import {
  NotificationStore,
  type NotificationSession,
} from '../notification-store';
import {
  TemplateDto,
  type TemplateQuery,
  type TemplateUpdate,
} from '../notification.dto';

function invalid(): never {
  throw new BadRequestException('Invalid template or variables');
}
function checkVersion(row: TemplateRecord, version: number) {
  if (row.version !== version) throw new ConflictException('Template changed');
}
// Validate the merged record on edit, preview, publication and dispatch, including legacy JSON.
export function checkedTemplate(
  input: TemplateDto | TemplateRecord,
): TemplateContent {
  const {
    code,
    name,
    channel,
    subject,
    subjectAr,
    body,
    bodyAr,
    variables = [],
  } = input;
  if (
    !Array.isArray(variables) ||
    variables.some((v) => !v || typeof v !== 'object' || Array.isArray(v))
  )
    invalid();
  const dto = plainToInstance(TemplateDto, {
    code,
    name,
    channel,
    subject,
    subjectAr,
    body,
    bodyAr,
    variables,
  });
  if (validateSync(dto, { whitelist: true, forbidNonWhitelisted: true }).length)
    invalid();
  const names = new Set(dto.variables?.map((v) => v.name));
  for (const key of names)
    if (key in Object.prototype || key === 'prototype') invalid();
  const used = new Set<string>();
  for (const text of [body, bodyAr, subject, subjectAr]) {
    if (!text) continue;
    let count = 0;
    const remainder = text.replace(
      /\{\{([a-zA-Z_][a-zA-Z0-9_]*)\}\}/g,
      (_, key: string) => {
        if (!names.has(key) || ++count > 64) invalid();
        used.add(key);
        return '';
      },
    );
    if (/[{}]/.test(remainder)) invalid();
  }
  if (names.size !== used.size) invalid();
  return { ...dto, variables: dto.variables ?? [] };
}

export function render(row: TemplateRecord, values: Record<string, string>) {
  const template = MessageTemplate.create(checkedTemplate(row));
  if (
    !values ||
    Array.isArray(values) ||
    typeof values !== 'object' ||
    Object.keys(values).length > 32
  )
    invalid();
  for (const [key, value] of Object.entries(values)) {
    if (
      !template.variables.has(key) ||
      typeof value !== 'string' ||
      !value.trim() ||
      value.length > 500 ||
      /[\r\n]/.test(value)
    )
      invalid();
  }
  if (!template.canRender(values)) invalid();
  const result = template.render(values);
  for (const body of [result.body, result.bodyAr])
    if (!body.trim() || body.length > 10000) invalid();
  for (const title of [result.subject, result.subjectAr])
    if (
      title !== undefined &&
      (!title.trim() || title.length > 250 || /[\r\n]/.test(title))
    )
      invalid();
  return result;
}

export async function published(tx: NotificationSession, code: string) {
  const row = await tx.templates.find({ code });
  if (!row.isActive || !row.publishedAt) throw new NotFoundException();
  return row;
}
@Injectable()
export class TemplateUseCases {
  constructor(private readonly store: NotificationStore) {}
  get(actor: Actor, key: { id: string } | { code: string }) {
    Access.require(actor, 'template:read');
    return this.store.run((tx) => tx.templates.find(key));
  }
  list(actor: Actor, q: TemplateQuery) {
    Access.require(actor, 'template:read');
    return this.store.run((tx) =>
      tx.templates.list({
        ...q,
        isActive: q.isActive === undefined ? undefined : q.isActive === 'true',
      }),
    );
  }
  create(actor: Actor, dto: TemplateDto) {
    Access.require(actor, 'template:create');
    const data = checkedTemplate(dto);
    return this.store.run(async (tx) => {
      const saved = await tx.templates.create(data);
      await tx.audit(actor.userId, 'template.create', saved.id, {
        version: saved.version,
      });
      return saved;
    });
  }
  update(actor: Actor, id: string, dto: TemplateUpdate) {
    Access.require(actor, 'template:update');
    return this.store.run(async (tx) => {
      const previous = await tx.templates.find({ id });
      checkVersion(previous, dto.version);
      if (previous.isActive)
        throw new ConflictException('Deactivate before editing');
      const changes = Object.entries(dto).filter(
        ([k, v]) =>
          [
            'name',
            'subject',
            'subjectAr',
            'body',
            'bodyAr',
            'variables',
          ].includes(k) && v !== undefined,
      );
      if (!changes.length) throw new BadRequestException('No changes');
      const content = checkedTemplate({
        ...previous,
        ...Object.fromEntries(changes),
      });
      const saved = await tx.templates.change(id, dto.version, content);
      await tx.audit(actor.userId, 'template.update', id, {
        version: saved.version,
      });
      return saved;
    });
  }
  toggle(actor: Actor, id: string, version: number, active: boolean) {
    Access.require(actor, 'template:activate');
    return this.store.run(async (tx) => {
      const row = await tx.templates.find({ id });
      checkVersion(row, version);
      if (row.isActive === active)
        throw new ConflictException('Template already in requested state');
      if (active) checkedTemplate(row);
      const saved = await tx.templates.change(id, version, active);
      await tx.audit(
        actor.userId,
        active ? 'template.activate' : 'template.deactivate',
        id,
        { version: saved.version },
      );
      return saved;
    });
  }
  delete(actor: Actor, id: string, version: number) {
    Access.require(actor, 'template:delete');
    return this.store.run(async (tx) => {
      const row = await tx.templates.find({ id });
      checkVersion(row, version);
      if (row.isActive)
        throw new ConflictException('Deactivate before deletion');
      await tx.templates.delete(id, version);
      await tx.audit(actor.userId, 'template.delete', id, { version });
    });
  }
  preview(actor: Actor, id: string, variables: Record<string, string>) {
    Access.require(actor, 'template:render');
    return this.store.run(async (tx) =>
      render(await tx.templates.find({ id }), variables),
    );
  }
}
