import { Permission } from '../../authorization/catalog';
import {
  Controller,
  Get,
  Post,
  Patch,
  Put,
  Delete,
  HttpCode,
  Param,
  Body,
  Query,
  ParseUUIDPipe,
  ParseEnumPipe,
  UseGuards,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import { LocalGrants } from '../../auth/decorators/local-grants.decorator';
import { Roles } from '../../auth/roles.decorator';
import { Permissions } from '../../auth/permissions.decorator';
import { NotificationChannel as Channel } from '../../core/domain/notification/value-objects/notification-channel.enum';
import type { Notification } from '../../core/domain/notification/entities/notification.entity';
import {
  NotificationAccessPolicy as Access,
  type Actor,
  staff,
  publisher,
} from '../../core/application/notification/notification-access.policy';
import {
  InboxUseCases,
  PreferenceUseCases,
  TemplateUseCases,
  ManualDispatch,
} from '../../core/application/notification/use-cases';
import {
  SendDto,
  SendTemplateDto,
  Page,
  InboxQuery,
  EventQuery,
  PreferenceQuery,
  PreferenceDto,
  PreferenceBatch,
  TemplateDto,
  TemplateUpdate,
  TemplateQuery,
  TemplateCode,
  VersionBody,
  VersionQuery,
  RenderDto,
} from '../../core/application/notification/notification.dto';

function ok<T>(data: T) {
  return { success: true, data };
}
function notice(n: Notification) {
  const {
    id,
    userId,
    type,
    title,
    titleAr,
    message,
    messageAr,
    relatedEntityType,
    relatedEntityId,
    isRead,
    readAt,
    createdAt,
  } = n;
  return {
    id,
    userId,
    type,
    title,
    titleAr,
    message,
    messageAr,
    relatedEntityType,
    relatedEntityId,
    isRead,
    readAt,
    createdAt,
  };
}
function receipt(result: Awaited<ReturnType<ManualDispatch['send']>>) {
  return ok({
    id: result.notification.id,
    stored: result.stored,
    email: result.email,
  });
}
class OwnInboxGuard implements CanActivate {
  canActivate(context: ExecutionContext) {
    const { user, params } = context
      .switchToHttp()
      .getRequest<{ user: Actor; params: { userId?: string } }>();
    Access.owner(user, params.userId);
    return true;
  }
}

@LocalGrants(true)
@Controller('notifications')
export class NotificationDispatchController {
  constructor(private readonly dispatch: ManualDispatch) {}
  @Post()
  @Roles(...staff)
  @Permissions(Permission.NOTIFICATION_SEND)
  async send(@CurrentUser() actor: Actor, @Body() dto: SendDto) {
    return receipt(await this.dispatch.send(actor, dto));
  }
  @Post('templated')
  @Roles(...staff)
  @Permissions(Permission.NOTIFICATION_SEND_TEMPLATED)
  async sendTemplate(
    @CurrentUser() actor: Actor,
    @Body() dto: SendTemplateDto,
  ) {
    return receipt(await this.dispatch.templated(actor, dto));
  }
}

@LocalGrants(true)
@Controller('notifications/templates')
export class NotificationTemplateController {
  constructor(private readonly templates: TemplateUseCases) {}
  @Get()
  @Roles(...staff)
  @Permissions(Permission.TEMPLATE_READ)
  async list(@CurrentUser() actor: Actor, @Query() q: TemplateQuery) {
    const { data, total } = await this.templates.list(actor, q);
    return {
      ...ok(data),
      pagination: { total, limit: q.limit ?? 50, offset: q.offset ?? 0 },
    };
  }
  @Get('code/:code')
  @Roles(...staff)
  @Permissions(Permission.TEMPLATE_READ)
  async byCode(@CurrentUser() actor: Actor, @Param() key: TemplateCode) {
    return ok(await this.templates.get(actor, { code: key.code }));
  }
  @Get(':id')
  @Roles(...staff)
  @Permissions(Permission.TEMPLATE_READ)
  async get(
    @CurrentUser() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return ok(await this.templates.get(actor, { id }));
  }
  @Post()
  @Roles(...staff)
  @Permissions(Permission.TEMPLATE_CREATE)
  async create(@CurrentUser() actor: Actor, @Body() dto: TemplateDto) {
    return ok(await this.templates.create(actor, dto));
  }
  @Put(':id')
  @Roles(...staff)
  @Permissions(Permission.TEMPLATE_UPDATE)
  async update(
    @CurrentUser() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: TemplateUpdate,
  ) {
    return ok(await this.templates.update(actor, id, dto));
  }
  @Patch(':id/activate')
  @Roles(...publisher)
  @Permissions(Permission.TEMPLATE_ACTIVATE)
  async activate(
    @CurrentUser() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: VersionBody,
  ) {
    return ok(await this.templates.toggle(actor, id, dto.version, true));
  }
  @Patch(':id/deactivate')
  @Roles(...publisher)
  @Permissions(Permission.TEMPLATE_ACTIVATE)
  async deactivate(
    @CurrentUser() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: VersionBody,
  ) {
    return ok(await this.templates.toggle(actor, id, dto.version, false));
  }
  @Delete(':id')
  @HttpCode(204)
  @Roles(...publisher)
  @Permissions(Permission.TEMPLATE_DELETE)
  async delete(
    @CurrentUser() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() q: VersionQuery,
  ) {
    await this.templates.delete(actor, id, q.version);
  }
  @Post(':id/render')
  @Roles(...staff)
  @Permissions(Permission.TEMPLATE_RENDER)
  async preview(
    @CurrentUser() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RenderDto,
  ) {
    return ok(await this.templates.preview(actor, id, dto.variables));
  }
}

@UseGuards(OwnInboxGuard)
@Controller('notifications/preferences/user/:userId')
export class NotificationPreferenceController {
  constructor(private readonly prefs: PreferenceUseCases) {}
  @Get()
  async list(
    @CurrentUser() actor: Actor,
    @Param('userId', ParseUUIDPipe) id: string,
  ) {
    return ok(await this.prefs.overview(actor, id));
  }
  @Get('channel/:channel')
  async channel(
    @CurrentUser() actor: Actor,
    @Param('userId', ParseUUIDPipe) id: string,
    @Param('channel', new ParseEnumPipe(Channel)) channel: Channel,
  ) {
    return ok(await this.prefs.list(actor, id, channel));
  }
  @Get('check')
  async check(
    @CurrentUser() actor: Actor,
    @Param('userId', ParseUUIDPipe) id: string,
    @Query() q: PreferenceQuery,
  ) {
    return ok({
      enabled: (await this.prefs.channels(actor, id, q.eventType)).includes(
        q.channel,
      ),
    });
  }
  @Get('channels-for-event')
  async channels(
    @CurrentUser() actor: Actor,
    @Param('userId', ParseUUIDPipe) id: string,
    @Query() q: EventQuery,
  ) {
    return ok({ channels: await this.prefs.channels(actor, id, q.eventType) });
  }
  @Post()
  async set(
    @CurrentUser() actor: Actor,
    @Param('userId', ParseUUIDPipe) id: string,
    @Body() dto: PreferenceDto,
  ) {
    return ok((await this.prefs.set(actor, id, [dto]))[0]);
  }
  @Put()
  async bulk(
    @CurrentUser() actor: Actor,
    @Param('userId', ParseUUIDPipe) id: string,
    @Body() dto: PreferenceBatch,
  ) {
    return ok(await this.prefs.set(actor, id, dto.preferences));
  }
  @Post('channel/:channel/enable-all')
  @HttpCode(200)
  async enable(
    @CurrentUser() actor: Actor,
    @Param('userId', ParseUUIDPipe) id: string,
    @Param('channel', new ParseEnumPipe(Channel)) channel: Channel,
  ) {
    await this.prefs.setChannel(actor, id, channel, true);
    return { success: true };
  }
  @Post('channel/:channel/disable-all')
  @HttpCode(200)
  async disable(
    @CurrentUser() actor: Actor,
    @Param('userId', ParseUUIDPipe) id: string,
    @Param('channel', new ParseEnumPipe(Channel)) channel: Channel,
  ) {
    await this.prefs.setChannel(actor, id, channel, false);
    return { success: true };
  }
  @Post('initialize')
  async initialize(
    @CurrentUser() actor: Actor,
    @Param('userId', ParseUUIDPipe) id: string,
  ) {
    return ok(await this.prefs.initialize(actor, id));
  }
  @Post('reset')
  async reset(
    @CurrentUser() actor: Actor,
    @Param('userId', ParseUUIDPipe) id: string,
  ) {
    return ok(await this.prefs.initialize(actor, id, true));
  }
  @Delete()
  async clear(
    @CurrentUser() actor: Actor,
    @Param('userId', ParseUUIDPipe) id: string,
  ) {
    return ok({ deletedCount: await this.prefs.clear(actor, id) });
  }
}

@UseGuards(OwnInboxGuard)
@Controller('notifications')
export class NotificationController {
  constructor(private readonly inbox: InboxUseCases) {}
  @Get()
  async list(@CurrentUser() actor: Actor, @Query() q: InboxQuery) {
    const { notifications, total } = await this.inbox.list(actor, q);
    return {
      ...ok(notifications.map(notice)),
      pagination: { total, limit: q.limit ?? 50, offset: q.offset ?? 0 },
    };
  }
  @Get('user/:userId')
  async forUser(
    @CurrentUser() actor: Actor,
    @Param('userId', ParseUUIDPipe) id: string,
    @Query() q: Page,
  ) {
    return ok((await this.inbox.list(actor, q, id)).notifications.map(notice));
  }
  @Get('user/:userId/unread')
  async unread(
    @CurrentUser() actor: Actor,
    @Param('userId', ParseUUIDPipe) id: string,
    @Query() q: Page,
  ) {
    return ok(
      (
        await this.inbox.list(actor, { ...q, isRead: 'false' }, id)
      ).notifications.map(notice),
    );
  }
  @Get('user/:userId/unread/count')
  async count(
    @CurrentUser() actor: Actor,
    @Param('userId', ParseUUIDPipe) id: string,
  ) {
    return ok({ unreadCount: await this.inbox.unread(actor, id) });
  }
  @Get('user/:userId/stats')
  async stats(
    @CurrentUser() actor: Actor,
    @Param('userId', ParseUUIDPipe) id: string,
  ) {
    return ok(await this.inbox.stats(actor, id));
  }
  @Post('user/:userId/read-all')
  @HttpCode(200)
  async markAll(
    @CurrentUser() actor: Actor,
    @Param('userId', ParseUUIDPipe) id: string,
  ) {
    return ok({ markedCount: await this.inbox.markAll(actor, id) });
  }
  @Delete('user/:userId')
  async clear(
    @CurrentUser() actor: Actor,
    @Param('userId', ParseUUIDPipe) id: string,
  ) {
    return ok({ deletedCount: await this.inbox.clear(actor, id) });
  }
  @Get(':id')
  async get(
    @CurrentUser() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return ok(notice(await this.inbox.get(actor, id)));
  }
  @Patch(':id/read')
  async read(
    @CurrentUser() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return ok(notice(await this.inbox.mark(actor, id, true)));
  }
  @Patch(':id/unread')
  async markUnread(
    @CurrentUser() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return ok(notice(await this.inbox.mark(actor, id, false)));
  }
  @Delete(':id')
  @HttpCode(204)
  async delete(
    @CurrentUser() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    await this.inbox.delete(actor, id);
  }
}
