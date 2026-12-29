import { ChevronDown } from 'lucide-react';
import Link from 'next/link';
import { translate } from '@/lib/content';
import { size, ensure } from '@/lib/records/api';
import { category, channel } from '@/lib/records/contracts';
import { when } from '../portal/queues';
import { Control } from './control';
import { Empty, FilesList, Item, Pager, term, type Props } from './shared';

export async function support({ lang, formKey, id, api, page, rights }: Props) {
  const tr = translate(lang),
    path = '/portal/support',
    button = { lang, formKey };
  const t = id && id !== 'new' ? await api.ticket(id) : undefined;
  const back = (
    <Link href={path} prefetch={false} className="text-link">
      {tr('All tickets', 'كل التذاكر')}
    </Link>
  );
  const inputs = (
    <>
      <label>
        {tr('Subject', 'الموضوع')}
        <input
          name="subject"
          dir="auto"
          minLength={5}
          maxLength={200}
          required
          defaultValue={t?.subject}
        />
      </label>
      <label>
        {tr('Description', 'الوصف')}
        <small>
          {tr(
            'Include at least 20 characters. Leave out passwords and card details.',
            'أدخل ٢٠ حرفًا على الأقل. لا تُدرج كلمات المرور أو بيانات البطاقات.',
          )}
        </small>
        <textarea
          name="description"
          dir="auto"
          rows={6}
          required
          minLength={20}
          maxLength={10000}
          defaultValue={t?.description}
        />
      </label>
    </>
  );
  if (id === 'new') {
    ensure(rights.create, 403);
    await api.tickets();
    return (
      <>
        {back}
        <section className="portal-box">
          <h2>{tr('New ticket', 'تذكرة جديدة')}</h2>
          <Control
            {...button}
            target={{ op: 'create' }}
            primary
            label={tr('Submit ticket', 'إرسال التذكرة')}
          >
            <label>
              {tr('Category', 'الفئة')}
              <select name="category" required defaultValue="">
                <option value="">{tr('Choose…', 'اختر…')}</option>
                {category.options.map((v) => (
                  <option value={v} key={v}>
                    {term(lang, v)}
                  </option>
                ))}
              </select>
            </label>
            {inputs}
          </Control>
        </section>
      </>
    );
  }
  if (t) {
    const version = t.updatedAt;
    const files = await api.documents('support', t.id);
    return (
      <>
        {back}
        <section className="portal-box">
          <small>
            <bdi>{t.ticketNumber}</bdi> · {term(lang, t.category)}
          </small>
          <h2>
            <bdi>{t.subject}</bdi>
          </h2>
          <p className="verbatim" dir="auto">
            {t.description}
          </p>
          <Item
            title={
              term(lang, t.priority) +
              ' · ' +
              (t.isAssigned
                ? tr('Assigned', 'تم الإسناد')
                : tr('Unassigned', 'لم يتم الإسناد'))
            }
            tag={term(lang, t.status)}
            detail={t.isOverdue ? tr('Overdue', 'متأخر') : undefined}
          />
          <Item
            title={tr('Opened', 'تاريخ الفتح')}
            detail={when(lang, t.createdAt)}
          />
          {t.resolvedAt && (
            <Item
              title={tr('Resolved', 'تم الحل')}
              detail={when(lang, t.resolvedAt)}
            />
          )}
          <Item
            title={tr('Last update', 'آخر تحديث')}
            detail={when(lang, t.updatedAt)}
          />
          {rights.edit && t.status === 'open' && (
            <details className="record-expand">
              <summary>
                <span>{tr('Edit ticket', 'تعديل التذكرة')}</span>
                <ChevronDown size={18} />
              </summary>
              <Control
                {...button}
                key={version}
                target={{ op: 'edit', id: t.id, version }}
                label={tr('Save changes', 'حفظ التغييرات')}
              >
                {inputs}
              </Control>
            </details>
          )}
          {rights.edit && ['resolved', 'closed'].includes(t.status) && (
            <Control
              {...button}
              target={{ op: 'reopen', id: t.id, version }}
              label={tr('Reopen ticket', 'إعادة فتح التذكرة')}
              warning={tr(
                'Return this ticket to the open queue.',
                'إعادة التذكرة إلى قائمة التذاكر المفتوحة.',
              )}
            />
          )}
          <Link href="/contact" className="text-link">
            {tr(
              'Contact the firm to follow up on this ticket',
              'اتصل بالمكتب لمتابعة هذه التذكرة',
            )}
          </Link>
        </section>
        <section className="portal-box">
          <FilesList lang={lang} files={files} />
        </section>
      </>
    );
  }
  const rows = await api.tickets(page);
  return (
    <section className="portal-box">
      <div className="record-line">
        <h2>{tr('My tickets', 'تذاكري')}</h2>
        {rights.create && (
          <Link className="action" prefetch={false} href={path + '/new'}>
            {tr('New ticket', 'تذكرة جديدة')}
          </Link>
        )}
      </div>
      {!rows.length && <Empty lang={lang} />}
      {rows.slice(0, size).map((r) => (
        <Item
          key={r.id}
          href={path + '/' + r.id}
          title={<bdi>{r.subject}</bdi>}
          detail={
            <>
              <bdi>{r.ticketNumber}</bdi> · {term(lang, r.category)} ·{' '}
              {when(lang, r.updatedAt)}
            </>
          }
          tag={term(lang, r.status)}
        />
      ))}
      <Pager {...{ lang, page, path, more: rows.length > size }} />
    </section>
  );
}
export async function notifications({
  lang,
  formKey,
  api,
  page,
  filter,
}: Props) {
  const tr = translate(lang),
    path = '/portal/notifications',
    button = { lang, formKey };
  const mode = ['read', 'unread'].includes(filter) ? filter : '';
  const { items, unread, more } = await api.notifications(page, mode);
  return (
    <section className="portal-box">
      <div className="record-line">
        <h2>
          {tr('Inbox', 'صندوق الوارد')} · {unread} {tr('unread', 'غير مقروء')}
        </h2>
        <Link
          className="text-link"
          prefetch={false}
          href="/account/preferences"
        >
          {tr('Delivery preferences', 'تفضيلات الإشعارات')}
        </Link>
      </div>
      <div className="control-buttons tabs">
        {[
          ['', tr('All', 'الكل')],
          ['unread', tr('Unread', 'غير مقروء')],
          ['read', tr('Read', 'مقروء')],
        ].map(([key, title]) => (
          <Link
            key={key}
            aria-current={mode === key ? 'page' : undefined}
            prefetch={false}
            href={path + (key ? '?filter=' + key : '')}
          >
            {title}
          </Link>
        ))}
      </div>
      {!items.length && <Empty lang={lang} />}
      {items.slice(0, size).map((n) => (
        <article key={n.id} className="notice">
          <Item
            title={<bdi>{(lang === 'ar' && n.titleAr) || n.title}</bdi>}
            detail={when(lang, n.createdAt)}
            tag={!n.isRead && tr('Unread', 'غير مقروء')}
          />
          <p dir="auto" className="verbatim">
            {(lang === 'ar' && n.messageAr) || n.message}
          </p>
          <div className="control-buttons">
            <Control
              {...button}
              target={{ op: 'mark', id: n.id, read: !n.isRead }}
              label={
                n.isRead
                  ? tr('Mark unread', 'تحديد كغير مقروء')
                  : tr('Mark read', 'تحديد كمقروء')
              }
            />
            <Control
              {...button}
              target={{ op: 'remove', id: n.id }}
              label={tr('Delete', 'حذف')}
              danger
              warning={tr(
                'Permanently delete this notification.',
                'حذف هذا الإشعار نهائيًا.',
              )}
            />
          </div>
        </article>
      ))}
      <Pager {...{ lang, page, path, more, filter: mode }} />
      <div className="control-buttons bulk">
        {unread > 0 && (
          <Control
            {...button}
            target={{ op: 'readAll' }}
            label={tr('Mark all read', 'تحديد الكل كمقروء')}
            warning={tr(
              'Mark all notifications on every page as read.',
              'تحديد كل الإشعارات في جميع الصفحات كمقروءة.',
            )}
          />
        )}
        {!!items.length && (
          <Control
            {...button}
            target={{ op: 'clear' }}
            label={tr('Delete all', 'حذف الكل')}
            danger
            warning={tr(
              'Permanently delete all notifications, including those hidden by filters.',
              'حذف جميع الإشعارات نهائيًا بما فيها المخفية بالتصفية.',
            )}
          />
        )}
      </div>
    </section>
  );
}
export async function preferences({ lang, formKey, api }: Props) {
  const tr = translate(lang),
    button = { lang, formKey };
  const rows = await api.preferences();
  const warning = tr(
    'This restores default delivery and may re-enable notifications you disabled.',
    'ستعود الإعدادات الافتراضية وقد تُفعّل الإشعارات التي أوقفتها.',
  );
  return (
    <section className="portal-box">
      <h2>{tr('Delivery preferences', 'تفضيلات الإشعارات')}</h2>
      <p>
        {tr(
          'By default, email and in-app notifications are enabled. Other channels are off. Availability depends on the delivery service.',
          'تُفعّل إشعارات البريد الإلكتروني والتطبيق افتراضيًا وتُعطّل بقية القنوات. يعتمد التوصيل على توفر الخدمة.',
        )}
      </p>
      {!rows.length && (
        <Control
          {...button}
          target={{ op: 'initialize' }}
          label={tr('Set up preferences', 'إعداد التفضيلات')}
          warning={tr(
            'Create the default notification settings.',
            'إنشاء إعدادات الإشعارات الافتراضية.',
          )}
        />
      )}
      {channel.options.map((ch) => {
        const values = rows.filter((p) => p.channel === ch),
          all = values.find((p) => p.eventType === '*');
        return (
          <details key={ch} className="record-expand">
            <summary>
              <span>
                {term(lang, ch)}
                {all &&
                  ' · ' +
                    (all.enabled
                      ? tr('Default on', 'مفعّل افتراضيًا')
                      : tr('Default off', 'معطّل افتراضيًا'))}
              </span>
              <ChevronDown size={18} />
            </summary>
            <div className="control-buttons">
              {[true, false].map((enabled) => (
                <Control
                  key={String(enabled)}
                  {...button}
                  target={{ op: 'channel', channel: ch, enabled }}
                  label={
                    enabled
                      ? tr('Enable all', 'تفعيل الكل')
                      : tr('Disable all', 'تعطيل الكل')
                  }
                  warning={tr(
                    'Apply to all current and future events on this channel.',
                    'تطبيق على جميع الأحداث الحالية والمستقبلية في هذه القناة.',
                  )}
                />
              ))}
            </div>
            {values
              .filter((p) => p.eventType !== '*')
              .map((p) => (
                <div className="record-line preference" key={p.eventType}>
                  <div>
                    {term(lang, p.eventType)} ·{' '}
                    <strong>
                      {p.enabled ? tr('On', 'مفعّل') : tr('Off', 'معطّل')}
                    </strong>
                  </div>
                  <Control
                    {...button}
                    target={{
                      op: 'event',
                      channel: ch,
                      eventType: p.eventType,
                      enabled: !p.enabled,
                    }}
                    label={
                      p.enabled
                        ? tr('Turn off', 'إيقاف')
                        : tr('Turn on', 'تفعيل')
                    }
                  />
                </div>
              ))}
          </details>
        );
      })}
      {!!rows.length && (
        <div className="control-buttons bulk">
          <Control
            {...button}
            target={{ op: 'reset' }}
            label={tr('Reset defaults', 'استعادة الإعدادات الافتراضية')}
            warning={warning}
          />
          <Control
            {...button}
            target={{ op: 'deletePreferences' }}
            label={tr('Delete preferences', 'حذف التفضيلات')}
            danger
            warning={warning}
          />
        </div>
      )}
    </section>
  );
}
