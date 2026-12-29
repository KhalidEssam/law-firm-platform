import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { NotificationChannel as Channel } from '../../domain/notification/value-objects/notification-channel.enum';
import { Notification } from '../../domain/notification/entities/notification.entity';
import { NotificationAccessPolicy as Access } from './notification-access.policy';
import { InboxUseCases } from './use-cases/notification.use-cases';
import { isChannelEnabled as enabled } from '../../domain/notification/entities/notification-preference.entity';
import { PreferenceUseCases } from './use-cases/notification-preference.use-cases';
import {
  TemplateUseCases,
  checkedTemplate,
  render,
} from './use-cases/message-template.use-cases';
import {
  ManualDispatch,
  NotificationWorker,
} from './use-cases/dispatch.use-cases';
import { EmailNotificationSender } from './email-notification.sender';
import { createTransport } from 'nodemailer';

jest.mock('nodemailer', () => ({ createTransport: jest.fn() }));
const actor = (role: string, ...permissions: string[]) => ({
  userId: randomUUID(),
  status: 'active' as const,
  roles: [role],
  permissions,
});
const template = {
  id: randomUUID(),
  version: 1,
  isActive: false,
  publishedAt: null,
  createdAt: new Date(),
  updatedAt: new Date(),
  name: 'Notice',
  code: 'test_notice',
  channel: Channel.EMAIL,
  body: '{{first}} and {{second}}',
  bodyAr: '{{first}}',
  variables: [
    { name: 'first', required: true },
    { name: 'second', required: false, defaultValue: 'second' },
  ],
};

describe('ACCESS-03 notification authorization', () => {
  it.each([
    'notification:send',
    'notification:send-templated',
    'template:read',
    'template:create',
    'template:update',
    'template:render',
  ] as const)('requires role and grant for %s', (op) => {
    for (const who of [
      actor('subscriber', op),
      actor('admin'),
      actor('system', op),
      { ...actor('admin', op), status: 'pending' as const },
    ])
      expect(() => Access.require(who, op)).toThrow(ForbiddenException);
    Access.require(actor('admin', op), op);
    Access.require(actor('system_admin', op), op);
  });
  it.each(['template:activate', 'template:delete'] as const)(
    'limits %s to the publishing role',
    (op) => {
      expect(() => Access.require(actor('admin', op), op)).toThrow(
        ForbiddenException,
      );
      Access.require(actor('system_admin', op), op);
    },
  );
  it('denies foreign personal operations inside use cases before querying', () => {
    const store = { run: jest.fn() };
    const admin = actor('system_admin', 'template:delete');
    const inbox = new InboxUseCases(store),
      prefs = new PreferenceUseCases(store);
    const other = randomUUID();
    for (const attempt of [
      () => inbox.clear(admin, other),
      () => inbox.list(admin, { userId: other }),
      () => inbox.markAll(admin, other),
      () => inbox.unread(admin, other),
      () => inbox.stats(admin, other),
      () => prefs.list(admin, other),
      () => prefs.clear(admin, other),
      () => prefs.initialize(admin, other, true),
      () => prefs.setChannel(admin, other, Channel.EMAIL, true),
    ])
      expect(attempt).toThrow(NotFoundException);
    expect(store.run).not.toHaveBeenCalled();
  });
  it('denies template, worker and manual operations outside the controller', () => {
    const store = { run: jest.fn() };
    const delivery = store as never;
    const user = actor('subscriber');
    expect(() =>
      new TemplateUseCases(store).get(user, { id: template.id }),
    ).toThrow(ForbiddenException);
    expect(() => new ManualDispatch(delivery).send(user, {} as never)).toThrow(
      ForbiddenException,
    );
    expect(() =>
      new NotificationWorker(delivery).dispatch(
        actor('admin', 'notification:dispatch'),
        {} as never,
      ),
    ).toThrow(ForbiddenException);
    expect(store.run).not.toHaveBeenCalled();
  });
  it('resolves event, channel and default settings without overriding a denial', () => {
    const channel = Channel.EMAIL,
      eventType = 'CALL_REQUEST_CREATED';
    expect(enabled([], eventType, channel)).toBe(true);
    expect(enabled([], eventType, Channel.SMS)).toBe(false);
    expect(
      enabled(
        [{ channel, eventType: '*', enabled: false }],
        eventType,
        channel,
      ),
    ).toBe(false);
    expect(
      enabled(
        [
          { channel, eventType, enabled: false },
          { channel, eventType: '*', enabled: true },
        ],
        eventType,
        channel,
      ),
    ).toBe(false);
  });
  it('renders values once, preserving literal placeholder text and defaults', () => {
    expect(render(template, { first: '{{second}}' }).body).toEqual(
      '{{second}} and second',
    );
  });
  it.each([
    { variables: 42 },
    { body: '{{missing}}' },
    { variables: [{ name: 'constructor', required: true }] },
    { bodyAr: '{{unclosed' },
    { channel: Channel.PUSH },
  ])('rejects invalid stored content %j', (patch) => {
    expect(() => checkedTemplate({ ...template, ...patch })).toThrow();
  });
  it('escapes email HTML while keeping the plain text version intact', async () => {
    const sendMail = jest.fn().mockResolvedValue({});
    (createTransport as jest.Mock).mockReturnValue({ sendMail });
    const notice = Notification.create({
      userId: randomUUID(),
      type: '<event>',
      title: '<b>Title</b>',
      message: 'A & B\n<i>test</i>',
    });
    await new EmailNotificationSender().send(notice, 'test@example.test');
    const mail = sendMail.mock.calls[0][0];
    expect(mail.text).toBe(notice.message);
    expect(mail.html).toContain('A &amp; B<br>&lt;i&gt;test&lt;/i&gt;');
    expect(mail.html).toContain('&lt;b&gt;Title&lt;/b&gt;');
    expect(mail.html).toContain('&lt;event&gt;');
  });
});
