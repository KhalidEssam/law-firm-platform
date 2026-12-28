import { ConflictException } from '@nestjs/common';
import type { Prisma, MessageTemplate } from '@prisma/client';
import type {
  IMessageTemplateRepository,
  TemplateContent,
  MessageTemplateListOptions,
} from '../../../core/domain/notification/ports';
import { NotificationChannelMapper } from '../../../core/domain/notification/value-objects/notification-channel.enum';

function project(row: MessageTemplate) {
  return {
    ...row,
    channel: NotificationChannelMapper.toDomain(row.channel),
    subject: row.subject ?? undefined,
    subjectAr: row.subjectAr ?? undefined,
    variables: row.variables ?? [],
  };
}
function fields(t: TemplateContent) {
  return { ...t, variables: t.variables.map((v) => ({ ...v })) };
}
export class PrismaMessageTemplateRepository
  implements IMessageTemplateRepository
{
  constructor(private readonly db: Prisma.TransactionClient) {}
  async find(where: { id: string } | { code: string }) {
    return project(await this.db.messageTemplate.findUniqueOrThrow({ where }));
  }
  async list(q: MessageTemplateListOptions) {
    const where: Prisma.MessageTemplateWhereInput = {
      channel: q.channel,
      isActive: q.isActive,
    };
    if (q.search)
      where.OR = [
        { code: { contains: q.search, mode: 'insensitive' } },
        { name: { contains: q.search, mode: 'insensitive' } },
      ];
    const data = await this.db.messageTemplate.findMany({
      where,
      take: q.limit ?? 50,
      skip: q.offset ?? 0,
      orderBy: [{ [q.orderBy ?? 'code']: q.orderDir ?? 'asc' }, { id: 'asc' }],
    });
    return {
      data: data.map(project),
      total: await this.db.messageTemplate.count({ where }),
    };
  }
  async create(t: TemplateContent) {
    return project(
      await this.db.messageTemplate.create({
        data: { ...fields(t), isActive: false },
      }),
    );
  }
  async change(id: string, version: number, change: TemplateContent | boolean) {
    const data =
      typeof change === 'boolean'
        ? { isActive: change, publishedAt: change ? new Date() : null }
        : fields(change);
    const result = await this.db.messageTemplate.updateMany({
      where: { id, version, isActive: change === false },
      data: { ...data, version: { increment: 1 } },
    });
    if (!result.count)
      throw new ConflictException('Template state or version changed');
    return this.find({ id });
  }
  async delete(id: string, version: number) {
    const result = await this.db.messageTemplate.deleteMany({
      where: { id, version, isActive: false },
    });
    if (!result.count)
      throw new ConflictException('Template state or version changed');
  }
}
