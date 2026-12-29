'use client';
import { useState, useTransition } from 'react';
import { ChevronDown } from 'lucide-react';
import { translate, type Language } from '@/lib/content';
import type { Kind } from '@/lib/portal/access';
import type { Task } from '@/lib/work/access';
import { act } from '@/lib/work/action';

export function TimeFields({
  lang,
  initial,
}: {
  lang: Language;
  initial?: { scheduledAt: string; durationMinutes: number };
}) {
  const t = translate(lang);
  return (
    <>
      <label className="request-field">
        {t('Date and time (UTC)', 'التاريخ والوقت (UTC)')}
        <input
          dir="ltr"
          name="scheduledAt"
          type="datetime-local"
          defaultValue={initial?.scheduledAt.slice(0, 16)}
          required
        />
      </label>
      <label className="request-field">
        {t('Duration in minutes', 'المدة بالدقائق')}
        <input
          dir="ltr"
          name="durationMinutes"
          type="number"
          required
          min={15}
          max={120}
          defaultValue={initial?.durationMinutes ?? 30}
        />
      </label>
    </>
  );
}
function Fields({ task, lang }: { task: Task; lang: Language }) {
  const t = translate(lang);
  return (
    <>
      {task === 'messages' && (
        <>
          <small>
            {t(
              'Only the sent message is confirmed here. Message history is unavailable.',
              'يمكن هنا تأكيد إرسال الرسالة فقط. سجل الرسائل غير متاح.',
            )}
          </small>
          <label className="request-field">
            {t('Message to client', 'رسالة إلى العميل')}
            <textarea
              name="message"
              rows={5}
              dir="auto"
              maxLength={2000}
              required
            />
          </label>
        </>
      )}
      {task === 'send-quote' && (
        <>
          <label className="request-field">
            {t('Amount', 'المبلغ')}
            <input
              dir="ltr"
              type="number"
              step=".01"
              min=".01"
              max="999999999999"
              name="amount"
              required
            />
          </label>
          <label className="request-field">
            {t('Currency', 'العملة')}
            <select name="currency" defaultValue="" required>
              <option value="" disabled>
                {t('Choose currency', 'اختر العملة')}
              </option>
              {['SAR', 'USD', 'EUR'].map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </label>
          <label className="request-field">
            {t('Valid until (UTC)', 'صالح حتى (UTC)')}
            <input dir="ltr" type="datetime-local" name="validUntil" required />
          </label>
          <label className="request-field">
            {t('Notes for client (optional)', 'ملاحظات للعميل (اختياري)')}
            <textarea name="notes" dir="auto" rows={3} maxLength={3000} />
          </label>
        </>
      )}
      {(task === 'schedule' || task === 'reschedule') && (
        <TimeFields lang={lang} />
      )}
      {task === 'reschedule' && (
        <label className="request-field">
          {t('Reason (optional)', 'السبب (اختياري)')}
          <textarea name="reason" dir="auto" rows={3} maxLength={500} />
        </label>
      )}
      {(task === 'call-link' || task === 'schedule') && (
        <label className="request-field">
          {task === 'schedule'
            ? t('Meeting link (optional)', 'رابط الاجتماع (اختياري)')
            : t('Meeting link', 'رابط الاجتماع')}
          <input
            type="url"
            dir="ltr"
            name="callLink"
            maxLength={2048}
            required={task === 'call-link'}
          />
          <small>
            {t(
              'Use an HTTPS link from Google Meet, Microsoft Teams or Zoom.',
              'استخدم رابطًا آمنًا (HTTPS) من Google Meet أو Microsoft Teams أو Zoom.',
            )}
          </small>
        </label>
      )}
    </>
  );
}
type Props = {
  lang: Language;
  kind: Kind;
  id: string;
  formKey: string;
  revision: string;
  tasks: Task[];
  revising: boolean;
};
export function Forms({
  lang,
  kind,
  id,
  formKey,
  revision,
  tasks,
  revising,
}: Props) {
  const t = translate(lang);
  const [status, set] = useState(0),
    [pending, start] = useTransition();
  const labels: Record<Task, string> = {
    'in-progress': t('Start consultation', 'بدء الاستشارة'),
    messages: t('Send message', 'إرسال رسالة'),
    complete: t('Complete consultation', 'إنهاء الاستشارة'),
    'start-research': t('Start research', 'بدء البحث'),
    'start-drafting': revising
      ? t('Start revision', 'بدء التعديل')
      : t('Start drafting', 'بدء الصياغة'),
    'submit-for-review': t('Submit for review', 'إرسال للمراجعة'),
    'send-quote': t('Send quote', 'إرسال عرض سعر'),
    schedule: t('Schedule call', 'جدولة المكالمة'),
    reschedule: t('Reschedule call', 'إعادة جدولة المكالمة'),
    'call-link': t('Set meeting link', 'تحديد رابط الاجتماع'),
    start: t('Start call', 'بدء المكالمة'),
    end: t('End call', 'إنهاء المكالمة'),
    'no-show': t('Mark no-show', 'تسجيل عدم الحضور'),
  };
  const confirm: Partial<Record<Task, string>> = {
    'send-quote': t(
      'Send this version to the client and replace any previous quote.',
      'إرسال هذا الإصدار إلى العميل ليحل محل أي عرض سابق.',
    ),
    reschedule: t(
      'Change the appointment and clear the meeting link.',
      'تغيير الموعد وإزالة رابط الاجتماع.',
    ),
    'no-show': t(
      'I confirm the client did not attend.',
      'أؤكد عدم حضور العميل.',
    ),
    end: t(
      'End this call and mark it complete.',
      'إنهاء المكالمة وتسجيل اكتمالها.',
    ),
    complete: t('I have finished this consultation.', 'أؤكد إتمام الاستشارة.'),
    'submit-for-review': t(
      'Submit a new draft version for internal review.',
      'تقديم إصدار جديد للمسودة للمراجعة الداخلية.',
    ),
  };
  return (
    <>
      {status === 200 && (
        <p role="status">{t('Change confirmed.', 'تم تأكيد التغيير.')}</p>
      )}
      {!tasks.length && (
        <p>
          {t(
            'No actions are available at this stage.',
            'لا تتوفر إجراءات في هذه المرحلة.',
          )}
        </p>
      )}
      {tasks.map((task) => (
        <details
          name="work-task"
          key={revision + task}
          onToggle={(e) => {
            if (e.currentTarget.open && status !== 409 && status < 500) set(0);
          }}
        >
          <summary>
            {labels[task]}
            <ChevronDown size={18} />
          </summary>
          <form
            method="post"
            autoComplete="off"
            className="request-form"
            onSubmit={(e) => {
              e.preventDefault();
              if (pending) return;
              const form = e.currentTarget,
                { confirm, ...fields } = Object.fromEntries(new FormData(form));
              set(0);
              start(async () => {
                const result = await act(formKey, {
                  kind,
                  id,
                  task,
                  revision,
                  confirm,
                  fields,
                });
                set(result);
                if (result === 200) {
                  form.reset();
                  form.closest('details')?.removeAttribute('open');
                }
              });
            }}
          >
            <Fields task={task} lang={lang} />
            <label className="check-field">
              <span>
                {confirm[task] ||
                  t('I confirm this action.', 'أؤكد هذا الإجراء.')}
              </span>
              <input type="checkbox" name="confirm" value="yes" required />
            </label>
            <button
              className="action"
              disabled={pending || status === 409 || status >= 500}
            >
              {pending ? t('Saving…', 'جارٍ الحفظ…') : labels[task]}
            </button>
          </form>
        </details>
      ))}
      {status >= 400 && (
        <div role="alert">
          {status === 400
            ? t(
                'Check required fields, amounts, future dates and approved meeting links.',
                'تحقق من الحقول المطلوبة والمبالغ والتواريخ المستقبلية وروابط الاجتماعات المعتمدة.',
              )
            : status === 409
              ? t(
                  'The record has changed or the time is unavailable. Reload before retrying.',
                  'تغيّر السجل أو الموعد غير متاح. أعد التحميل قبل المحاولة.',
                )
              : status === 429
                ? t(
                    'Please wait a few minutes before retrying.',
                    'انتظر بضع دقائق قبل المحاولة.',
                  )
                : t(
                    'We could not confirm this action. Check the record before retrying.',
                    'تعذر تأكيد الإجراء. راجع السجل قبل المحاولة.',
                  )}
          <a
            className="text-link"
            href={
              '/work/' + (kind === 'litigation' ? 'cases' : kind) + '/' + id
            }
          >
            {t('Reload assignment', 'إعادة تحميل المهمة')}
          </a>
        </div>
      )}
    </>
  );
}
