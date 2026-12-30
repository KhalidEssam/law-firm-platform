import { randomUUID } from 'node:crypto';
import type { ReactNode } from 'react';
import { csrf, type Action } from '@/lib/auth/changes';
import type { PersonalRecord } from '@/lib/auth/customer-records';
import { isolatedContext, webSession } from '@/lib/auth/web-session';
import { translate, type Language } from '@/lib/content';
import { Pending } from './pending';
import styles from './changes.module.css';

export async function Change({
  op,
  target = '',
  rev = '',
  stage = 'submit',
  receipt = randomUUID(),
  lang,
  children,
  label,
}: {
  op: Action;
  target?: string;
  rev?: string;
  stage?: 'start' | 'submit' | 'confirm';
  receipt?: string;
  lang: Language;
  children?: ReactNode;
  label: string;
}) {
  const ctx = await isolatedContext();
  if (!ctx?.settings.mutations || !ctx.token) return null;
  const proof = csrf(
      ctx.settings.key,
      ctx.token,
      receipt,
      op,
      target,
      rev,
      stage,
    ),
    tr = translate(lang);
  return (
    <Pending
      op={op}
      label={label}
      receipt={receipt}
      className={styles.form}
      busy={tr('Please wait…', 'يرجى الانتظار…')}
    >
      {Object.entries({ op, target, rev, stage, key: receipt, proof }).map(
        ([name, value]) => (
          <input type="hidden" key={name} name={name} value={value} />
        ),
      )}
      {children}
    </Pending>
  );
}
export function ProfileChanges({
  lang,
  data,
}: {
  lang: Language;
  data: {
    version?: string;
    fullName: string | null;
    city: string | null;
    profession: string | null;
  };
}) {
  if (!data.version) return null;
  const tr = translate(lang);
  return (
    <>
      <Change
        op="profile"
        rev={data.version}
        lang={lang}
        label={tr('Save details', 'حفظ البيانات')}
      >
        <h2>{tr('Edit my profile', 'تعديل ملفي')}</h2>
        <label>
          {tr('City', 'المدينة')}
          <input
            name="city"
            dir="auto"
            defaultValue={data.city ?? ''}
            required={!!data.city}
            minLength={2}
            maxLength={80}
          />
        </label>
        <label>
          {tr('Profession', 'المهنة')}
          <input
            name="profession"
            dir="auto"
            defaultValue={data.profession ?? ''}
            required={!!data.profession}
            minLength={2}
            maxLength={80}
          />
        </label>
      </Change>
      <Change
        op="name"
        rev={data.version}
        lang={lang}
        stage="start"
        label={tr('Verify and review name', 'تحقق وراجع الاسم')}
      >
        <h2>{tr('Change my name', 'تغيير اسمي')}</h2>
        <label>
          {tr('New full name', 'الاسم الكامل الجديد')}
          <input
            name="fullName"
            dir="auto"
            defaultValue={data.fullName ?? ''}
            required
            minLength={2}
            maxLength={120}
          />
        </label>
        <p>
          {tr(
            'Sign in again, then confirm the change within five minutes.',
            'سجّل الدخول مجددًا ثم أكّد التغيير خلال خمس دقائق.',
          )}
        </p>
      </Change>
    </>
  );
}
export async function RecordChanges({
  section,
  item,
  lang,
}: {
  section: string;
  item?: PersonalRecord;
  lang: Language;
}) {
  if (process.env.TARGET_CUSTOMER_MUTATIONS !== 'local') return null;
  const state = await webSession();
  const access =
    state.mode === 'application-session' && state.state?.ok
      ? state.state.data.customer
      : null;
  const tr = translate(lang);
  if (!access) return null;
  if (section === 'notifications' && access.markNotifications) {
    if (!item)
      return (
        <Change
          lang={lang}
          op="readAll"
          label={tr('Mark all as read', 'تحديد الكل كمقروء')}
        />
      );
    if (item.section === 'notifications')
      return (
        <Change
          lang={lang}
          op={item.read ? 'unread' : 'read'}
          target={item.id}
          label={
            item.read
              ? tr('Mark as unread', 'تحديد كغير مقروء')
              : tr('Mark as read', 'تحديد كمقروء')
          }
        />
      );
  }
  if (section !== 'tickets') return null;
  const ticket = item?.section === 'tickets' && 'subject' in item ? item : null;
  if (item && (!ticket?.version || !access.updateTicket)) return null;
  if (!item && !access.createTicket) return null;
  if (ticket && ['closed', 'resolved'].includes(ticket.status))
    return (
      <Change
        lang={lang}
        op="reopen"
        target={ticket.id}
        rev={ticket.version}
        stage="start"
        label={tr('Verify to reopen', 'تحقق لإعادة الفتح')}
      >
        <p>
          {tr(
            'Sign in again to review reopening this ticket.',
            'سجل الدخول مجددًا لمراجعة إعادة فتح التذكرة.',
          )}
        </p>
      </Change>
    );
  if (ticket && ticket.status !== 'open') return null;
  return (
    <Change
      lang={lang}
      op={ticket ? 'edit' : 'create'}
      target={ticket?.id}
      rev={ticket?.version}
      label={
        ticket
          ? tr('Save ticket', 'حفظ التذكرة')
          : tr('Submit ticket', 'إرسال التذكرة')
      }
    >
      <h2>
        {ticket
          ? tr('Edit my ticket', 'تعديل تذكرتي')
          : tr('New support ticket', 'تذكرة دعم جديدة')}
      </h2>
      {!ticket && (
        <label>
          {tr('Category', 'التصنيف')}
          <select name="category" defaultValue="general">
            <option value="general">{tr('General', 'عام')}</option>
            <option value="technical">{tr('Technical', 'تقني')}</option>
            <option value="billing">{tr('Billing', 'الفواتير')}</option>
            <option value="complaint">{tr('Complaint', 'شكوى')}</option>
          </select>
        </label>
      )}
      <label>
        {tr('Subject', 'الموضوع')}
        <input
          dir="auto"
          required
          name="subject"
          defaultValue={ticket?.subject}
          minLength={5}
          maxLength={200}
        />
      </label>
      <label>
        {tr('Description (20–1,500 characters)', 'الوصف (٢٠ إلى ١٥٠٠ حرف)')}
        <textarea
          dir="auto"
          required
          rows={6}
          name="description"
          defaultValue={ticket?.description}
          minLength={20}
          maxLength={1500}
        />
      </label>
    </Change>
  );
}
