'use client';
import { useState, useTransition } from 'react';
import { ChevronDown } from 'lucide-react';
import { translate, type Language } from '@/lib/content';
import { change } from '@/lib/support/action';
import type { Operation } from '@/lib/support/contracts';

export function Controls({
  lang,
  formKey,
  id,
  revision,
  options,
  assigned,
  priorityField,
  agentField,
}: {
  lang: Language;
  formKey: string;
  id: string;
  revision: string;
  options: Operation[];
  assigned: boolean;
  priorityField: React.ReactNode;
  agentField: React.ReactNode;
}) {
  const t = translate(lang);
  const [pending, start] = useTransition(),
    [status, set] = useState(0);
  const labels: Record<Operation, string> = {
    assign: assigned
      ? t('Reassign ticket', 'إعادة إسناد التذكرة')
      : t('Assign ticket', 'إسناد التذكرة'),
    priority: t('Change priority', 'تغيير الأولوية'),
    'start-progress': t('Start work', 'بدء العمل'),
    resolve: t('Resolve ticket', 'حل التذكرة'),
    close: t('Close ticket', 'إغلاق التذكرة'),
    reopen: t('Reopen ticket', 'إعادة فتح التذكرة'),
    delete: t('Delete ticket', 'حذف التذكرة'),
  };
  const locked = status === 409 || status >= 500;
  return (
    <>
      {status === 200 && (
        <p role="status">{t('Ticket updated.', 'تم تحديث التذكرة.')}</p>
      )}
      {!options.length && (
        <p>
          {t(
            'No actions are available for this ticket.',
            'لا تتوفر إجراءات لهذه التذكرة.',
          )}
        </p>
      )}
      {options.map((op) => (
        <details
          className={op === 'delete' ? 'desk-delete' : undefined}
          key={revision + op}
          name="staff-action"
          onToggle={(e) => {
            if (e.currentTarget.open && !locked) set(0);
          }}
        >
          <summary>
            {labels[op]}
            <ChevronDown size={18} />
          </summary>
          <form
            className="request-form"
            method="post"
            autoComplete="off"
            onSubmit={(e) => {
              e.preventDefault();
              if (pending || locked) return;
              const form = e.currentTarget,
                fields = Object.fromEntries(new FormData(form));
              set(0);
              start(async () => {
                const code = await change(formKey, {
                  ...fields,
                  id,
                  op,
                  revision,
                });
                set(code);
                if (code === 200) {
                  form.reset();
                  form.closest('details')?.removeAttribute('open');
                }
              });
            }}
          >
            {op === 'assign' && agentField}
            {op === 'priority' && priorityField}
            <label className="check-field">
              <span>
                {op === 'delete'
                  ? t(
                      'Remove this closed ticket from the queue. This cannot be undone here.',
                      'إزالة التذكرة المغلقة من القائمة. لا يمكن التراجع عن ذلك هنا.',
                    )
                  : op === 'resolve'
                    ? t(
                        'I confirm the issue has been resolved.',
                        'أؤكد حل المشكلة.',
                      )
                    : op === 'assign' && assigned
                      ? t(
                          'Transfer access to the new agent.',
                          'نقل صلاحية الوصول إلى الموظف الجديد.',
                        )
                      : t('I confirm this change.', 'أؤكد هذا التغيير.')}
              </span>
              <input type="checkbox" required name="confirm" value="yes" />
            </label>
            <button
              disabled={pending || locked}
              className={op === 'delete' ? 'action danger' : 'action'}
            >
              {pending ? t('Saving…', 'جارٍ الحفظ…') : labels[op]}
            </button>
          </form>
        </details>
      ))}
      {status >= 400 && (
        <div role="alert">
          {status === 400
            ? t(
                'Check the agent ID or select a different priority.',
                'تحقق من معرّف الموظف أو اختر أولوية أخرى.',
              )
            : status === 409
              ? t(
                  'The ticket changed or the agent is ineligible. Reload before retrying.',
                  'تغيّرت التذكرة أو الموظف غير مؤهل. أعد التحميل قبل المحاولة.',
                )
              : status === 429
                ? t(
                    'Please wait a few minutes before trying again.',
                    'انتظر بضع دقائق قبل المحاولة مجددًا.',
                  )
                : t(
                    'We could not confirm the change. Review the ticket before retrying.',
                    'تعذر تأكيد التغيير. راجع التذكرة قبل المحاولة مرة أخرى.',
                  )}
          <a className="text-link" href={'/support/tickets/' + id}>
            {t('Reload ticket', 'إعادة تحميل التذكرة')}
          </a>
        </div>
      )}
    </>
  );
}
