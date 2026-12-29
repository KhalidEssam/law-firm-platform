'use client';
import { useState, useTransition, type ReactNode } from 'react';
import { translate, type Language } from '@/lib/content';
import { change } from '@/lib/records/action';
import type { Target } from '@/lib/records/contracts';

export function Control({
  lang,
  formKey,
  target,
  label,
  children,
  warning,
  danger = false,
  primary = false,
}: {
  lang: Language;
  formKey: string;
  target: Target;
  label: string;
  children?: ReactNode;
  warning?: string;
  danger?: boolean;
  primary?: boolean;
}) {
  const tr = translate(lang);
  const [status, set] = useState(0);
  const [pending, start] = useTransition();
  const [open, toggle] = useState(false);
  const error =
    status === 400
      ? tr(
          'Check field lengths, amounts and required values.',
          'تحقق من أطوال النصوص والمبالغ والحقول المطلوبة.',
        )
      : status === 409
        ? tr(
            'This record changed or the action is unavailable. Reload to review.',
            'تغيّر السجل أو تعذّر تنفيذ الإجراء. أعد تحميل الصفحة للمراجعة.',
          )
        : status === 404
          ? tr('This record is unavailable.', 'هذا السجل غير متاح.')
          : status === 429
            ? tr(
                'Please wait a few minutes before trying again.',
                'انتظر بضع دقائق قبل المحاولة مجددًا.',
              )
            : tr(
                'We could not confirm this change. Check your records before trying again.',
                'تعذر تأكيد التغيير. راجع سجلاتك قبل المحاولة مجددًا.',
              );
  return (
    <div className="record-control">
      {warning && !open ? (
        <button
          className={danger ? 'record-button red' : 'record-button'}
          onClick={() => {
            toggle(true);
            set(0);
          }}
        >
          {label}
        </button>
      ) : (
        <form
          method="post"
          autoComplete="off"
          onSubmit={(e) => {
            e.preventDefault();
            if (pending) return;
            const form = e.currentTarget,
              data = Object.fromEntries(new FormData(form));
            set(0);
            start(async () => {
              const result = await change(formKey, { ...data, ...target });
              set(result);
              if (result === 200) {
                form.reset();
                toggle(false);
              }
            });
          }}
        >
          {children}
          {warning && (
            <label className="confirm">
              <input type="checkbox" required name="confirm" />
              {warning}
            </label>
          )}
          <div className="control-buttons">
            <button
              type="submit"
              className={
                primary
                  ? 'action'
                  : danger
                    ? 'record-button red'
                    : 'record-button'
              }
              disabled={pending || (!!status && ![400, 200].includes(status))}
            >
              {pending ? tr('Saving…', 'جارٍ الحفظ…') : label}
            </button>
            {warning && (
              <button
                type="button"
                disabled={pending}
                className="text-link"
                onClick={() => {
                  toggle(false);
                  set(0);
                }}
              >
                {tr('Go back', 'رجوع')}
              </button>
            )}
          </div>
        </form>
      )}
      {status === 200 ? (
        <small role="status">{tr('Saved.', 'تم الحفظ.')}</small>
      ) : status > 0 ? (
        <p role="alert">
          {error}{' '}
          {status !== 400 && (
            <button className="text-link" onClick={() => location.reload()}>
              {tr('Reload', 'إعادة التحميل')}
            </button>
          )}
        </p>
      ) : null}
    </div>
  );
}
