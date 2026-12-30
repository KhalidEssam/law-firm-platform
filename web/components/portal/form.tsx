'use client';
import { useState, useSyncExternalStore, useTransition } from 'react';
import { change } from '@/lib/portal/actions';
import { fields, labels, words } from '@/lib/portal/fields';
import type { Kind, Operation } from '@/lib/portal/access';
import { translate, type Language } from '@/lib/content';

// There is no native POST handler on the page. Wait for the client submit
// handler before enabling any legal service action, including after reload.
const subscribe = () => () => {};
const client = () => true;
const server = () => false;

export function RequestForm({
  lang,
  kind,
  op,
  formKey,
  id,
  version,
  initial = {},
  quoteVersion,
}: {
  lang: Language;
  kind: Kind;
  op: Operation;
  formKey: string;
  id?: string;
  version?: string;
  initial?: Record<string, string>;
  quoteVersion?: number;
}) {
  const ready = useSyncExternalStore(subscribe, client, server);
  const tr = translate(lang);
  const [pending, start] = useTransition();
  const [result, set] = useState<{ status: number; field?: string }>();
  const title =
    op === 'create' && kind === 'opinions'
      ? tr('Save draft', 'حفظ المسودة')
      : tr(...labels[op]);
  const status = result?.status;
  const message =
    status === 400
      ? result?.field?.match(/^(plaintiff|defendant)/)
        ? tr(
            'Enter both the name and type for each party.',
            'أدخل اسم كل طرف ونوعه معًا.',
          )
        : result?.field === 'scheduledAt' || result?.field === 'preferredDate'
          ? tr(
              'Choose a future date and time.',
              'اختر تاريخًا ووقتًا في المستقبل.',
            )
          : tr(
              'Check the required fields and text lengths before trying again.',
              'تحقق من الحقول المطلوبة وأطوال النصوص قبل المحاولة مجددًا.',
            )
      : status === 409
        ? tr(
            'The request changed or this action is unavailable. Reload to check the latest details.',
            'تغيّر الطلب أو لم يعد الإجراء متاحًا. أعد تحميل الصفحة لمراجعة آخر التفاصيل.',
          )
        : status === 429
          ? tr(
              'Please wait a few minutes before trying again.',
              'يرجى الانتظار بضع دقائق قبل المحاولة مجددًا.',
            )
          : status === 404
            ? tr('Request unavailable.', 'الطلب غير متاح.')
            : tr(
                'We could not confirm this change. Check your requests before trying again.',
                'لم نتمكن من تأكيد هذا الإجراء. تحقق من طلباتك قبل المحاولة مجددًا.',
              );
  if (status === 200 && op === 'rate')
    return <p role="status">{tr('Rating saved.', 'تم حفظ التقييم.')}</p>;
  return (
    <form
      method="post"
      className="request-form"
      autoComplete="off"
      onSubmit={(e) => {
        e.preventDefault();
        if (pending) return;
        const form = e.currentTarget;
        const values = Object.fromEntries(new FormData(form));
        set(undefined);
        start(async () => {
          const response = await change(
            formKey,
            { kind, op, id, version },
            values,
          );
          set(response);
          if (response.status === 200) form.reset();
          if (response.field)
            (
              form.elements.namedItem(response.field) as HTMLElement | null
            )?.focus?.();
        });
      }}
    >
      {op === 'edit' && kind === 'litigation' && (
        <p>
          {tr(
            'Saving changes invalidates any outstanding quote.',
            'يؤدي حفظ التعديلات إلى إلغاء أي عرض سعر قائم.',
          )}
        </p>
      )}
      {op === 'message' && (
        <p>
          {tr(
            'Messages are sent to the consultation. Message history is unavailable here.',
            'تُرسل الرسائل إلى الاستشارة. سجل الرسائل غير متاح هنا.',
          )}
        </p>
      )}
      {op === 'dispute' && (
        <p>
          {tr(
            'Disputes are available for 48 hours after completion.',
            'يمكن فتح نزاع خلال ٤٨ ساعة من اكتمال الاستشارة.',
          )}
        </p>
      )}
      {op === 'reschedule' && (
        <p>
          {tr(
            'Choose a future time in UTC. The existing meeting link will be cleared.',
            'اختر موعدًا مستقبليًا بالتوقيت العالمي المنسق. سيتم حذف رابط الاجتماع الحالي.',
          )}
        </p>
      )}
      {op === 'accept' && (
        <>
          <input type="hidden" name="quoteVersion" value={quoteVersion} />
          <p>
            {tr('Accept quote version', 'قبول الإصدار رقم')} {quoteVersion} ·{' '}
            {tr('This does not take payment.', 'لن يتم تحصيل أي مبلغ هنا.')}
          </p>
        </>
      )}
      {fields(kind, op).map((f) => {
        const hint =
          f.type === 'number'
            ? tr('15 to 120 minutes', 'من ١٥ إلى ١٢٠ دقيقة')
            : !f.type && f.min && f.min > 1
              ? tr(
                  'At least ' + f.min + ' characters',
                  'الحد الأدنى ' + f.min + ' حرفًا',
                )
              : '';
        const key = op + '-' + f.name;
        const attrs = {
          name: f.name,
          id: key,
          required: !f.optional,
          defaultValue: initial[f.name],
          'aria-invalid': result?.field === f.name,
          'aria-describedby': hint ? key + '-hint' : undefined,
        };
        return (
          <div
            className={f.type === 'checkbox' ? 'check-field' : 'request-field'}
            key={key}
          >
            <label htmlFor={key}>
              {tr(...f.label)}
              {f.optional && <small> · {tr('optional', 'اختياري')}</small>}
            </label>
            {hint && <small id={key + '-hint'}>{hint}</small>}
            {f.choices ? (
              <select {...attrs} defaultValue={initial[f.name] ?? ''}>
                <option value="">{tr('Choose…', 'اختر…')}</option>
                {f.choices.map((c) => (
                  <option key={c} value={c}>
                    {words[c] ? tr(...words[c]) : c}
                  </option>
                ))}
              </select>
            ) : f.type ? (
              <input type={f.type} {...attrs} min={f.min} max={f.max} />
            ) : (f.max ?? 0) > 300 ? (
              <textarea
                dir="auto"
                rows={4}
                minLength={f.min}
                maxLength={f.max}
                {...attrs}
              />
            ) : (
              <input
                dir="auto"
                minLength={f.min}
                maxLength={f.max}
                {...attrs}
              />
            )}
          </div>
        );
      })}
      {status === 200 ? (
        <p role="status">
          {op === 'message'
            ? tr('Message sent.', 'تم إرسال الرسالة.')
            : tr('Changes saved.', 'تم حفظ التغييرات.')}
        </p>
      ) : status ? (
        <p role="alert">
          {message}{' '}
          {status !== 400 && (
            <button
              type="button"
              className="text-link"
              onClick={() => location.reload()}
            >
              {tr('Reload', 'إعادة التحميل')}
            </button>
          )}
        </p>
      ) : null}
      <button
        type="submit"
        className={'action ' + (op === 'cancel' ? 'danger' : '')}
        disabled={
          !ready || pending || (!!status && ![200, 400].includes(status))
        }
      >
        {pending ? tr('Saving…', 'جارٍ الحفظ…') : title}
      </button>
    </form>
  );
}
