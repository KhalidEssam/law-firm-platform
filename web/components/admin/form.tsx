'use client';
import { adminLabel } from '@/lib/admin/labels';
import { useState, useTransition, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { translate, type Language } from '@/lib/content';
import { submit } from '@/lib/admin/action';
import type { Outcome } from '@/lib/admin/api';

function input(form: HTMLFormElement, base: Record<string, unknown>) {
  const fields: Record<string, unknown> = { ...base },
    data: Record<string, unknown> = {};
  const group = (name: string) => (name === 'root' ? fields : data);
  for (const el of form.elements) {
    if (
      !(
        el instanceof HTMLInputElement ||
        el instanceof HTMLSelectElement ||
        el instanceof HTMLTextAreaElement
      ) ||
      !el.name
    )
      continue;
    const key = el.name,
      raw = el.value.trim();
    if (!raw) continue;
    let value: unknown = el.type === 'number' ? Number(raw) : el.value;
    switch (el.dataset.format) {
      case 'json':
        value = JSON.parse(raw);
        break;
      case 'list':
        value = raw.split(/[,،]/).map((x) => x.trim());
        break;
      case 'boolean':
        value = raw === 'true';
        break;
      case 'pairs': {
        const entries = raw.split(/\r?\n/).map((line) => {
          const at = line.indexOf('=');
          if (at < 1) throw Error();
          return [line.slice(0, at).trim(), line.slice(at + 1).trim()];
        });
        if (new Set(entries.map(([key]) => key)).size !== entries.length)
          throw Error();
        value = Object.fromEntries(entries);
        break;
      }
    }
    const parent = group(el.dataset.scope || '');
    const [set, item] = key.split('.');
    if (item) parent[set] = { ...(parent[set] as object), [item]: value };
    else parent[set] = value;
  }
  if (base.op === 'rule-create' || base.op === 'rule-update') {
    data.conditions ??= {};
    data.targetProviders ??= {};
  }
  if (base.op === 'render') fields.variables ??= {};
  if (base.op === 'send-templated') data.variables ??= {};
  if (base.op === 'template-create' || base.op === 'template-update') {
    data.variables ??= Array.from(
      new Set(
        ['body', 'bodyAr', 'subject', 'subjectAr'].flatMap((k) =>
          Array.from(
            String(data[k] ?? '').matchAll(/\{\{([A-Za-z_]\w*)\}\}/g),
            (m) => m[1],
          ),
        ),
      ),
      (name) => ({ name, required: true }),
    );
  }
  if (Object.keys(data).length) fields.data = data;
  return fields;
}
export function Message({ status, lang }: { status: number; lang: Language }) {
  const t = translate(lang),
    router = useRouter();
  const text =
    status === 400
      ? t(
          'Check the required fields, identifiers, ranges and variable names.',
          'راجع الحقول المطلوبة والمعرّفات والنطاقات وأسماء المتغيرات.',
        )
      : status === 409
        ? t(
            'This record changed or conflicts with an existing record. Reload before continuing.',
            'تغيّر السجل أو تعارض مع سجل آخر. أعد التحميل قبل المتابعة.',
          )
        : status === 404
          ? t(
              'Record unavailable. Check the identifier and access.',
              'السجل غير متاح. راجع المعرّف والصلاحيات.',
            )
          : status === 429
            ? t(
                'Too many requests. Please wait before retrying.',
                'طلبات كثيرة. انتظر قبل المحاولة مجددًا.',
              )
            : t(
                'Unable to confirm the result. Check the current record before retrying.',
                'تعذّر تأكيد النتيجة. راجع السجل الحالي قبل إعادة المحاولة.',
              );
  return (
    <div className="admin-alert" role="alert">
      {text}{' '}
      <button
        type="button"
        className="text-link"
        onClick={() => router.refresh()}
      >
        {t('Reload', 'إعادة التحميل')}
      </button>
    </div>
  );
}
function Result({ lang, out }: { lang: Language; out: Outcome }) {
  const t = translate(lang);
  if (out.kind === 'error') return <Message lang={lang} status={out.status} />;
  if (out.kind === 'unassigned')
    return (
      <div className="admin-alert" role="alert">
        {t(
          'No assignment was made. Check provider availability and the request state.',
          'لم يتم الإسناد. راجع توفر مقدم الخدمة وحالة الطلب.',
        )}
      </div>
    );
  return (
    <div className="admin-result" role="status">
      {out.kind === 'saved' ? (
        t('Changes saved.', 'تم حفظ التغييرات.')
      ) : out.kind === 'report' ? (
        t('Report status', 'حالة التقرير') +
        ' · ' +
        adminLabel(lang, out.status)
      ) : out.kind === 'assigned' ? (
        <>
          {t('Assigned to', 'تم الإسناد إلى')} <bdi>{out.id}</bdi>
        </>
      ) : out.kind === 'receipt' ? (
        <>
          <strong>
            {out.stored
              ? t('Stored in the inbox', 'تم الحفظ في صندوق الوارد')
              : t('Not stored in the inbox', 'لم يُحفظ في صندوق الوارد')}
          </strong>
          <div>
            {
              {
                accepted: t(
                  'Email accepted for delivery',
                  'قُبل البريد للإرسال',
                ),
                failed: t('Email failed', 'فشل إرسال البريد'),
                suppressed: t('Email suppressed', 'تم منع إرسال البريد'),
                unavailable: t('Email unavailable', 'البريد غير متاح'),
              }[out.email]
            }
          </div>
        </>
      ) : out.kind === 'test' ? (
        <>
          <strong>
            {out.result.matchingRule
              ? t('Matching rule', 'القاعدة المطابقة') +
                ' · ' +
                out.result.matchingRule.id
              : t('No match', 'لا توجد مطابقة')}
          </strong>
          {out.result.evaluatedRules.map((r) => (
            <div key={r.id}>
              <bdi>{r.id}</bdi> · {r.priority} · {adminLabel(lang, r.strategy)}{' '}
              · {r.matched ? t('Match', 'مطابقة') : t('Skipped', 'تم التجاوز')}
            </div>
          ))}
        </>
      ) : (
        <>
          <strong>{t('Preview', 'معاينة')}</strong>
          <div className="admin-preview">
            <div dir="ltr" lang="en">
              <b>{out.result.subject}</b>
              <div>{out.result.body}</div>
            </div>
            <div dir="rtl" lang="ar">
              <b>{out.result.subjectAr}</b>
              <div>{out.result.bodyAr}</div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
export function Form({
  lang,
  formKey,
  base,
  label,
  confirm,
  children,
}: {
  lang: Language;
  formKey: string;
  base: Record<string, unknown>;
  label: string;
  confirm?: string;
  children?: ReactNode;
}) {
  const t = translate(lang),
    [pending, start] = useTransition(),
    [out, set] = useState<Outcome>();
  const once = [
    'direct',
    'send',
    'send-templated',
    'assign',
    'reassign',
    'generate',
  ].includes(String(base.op));
  const done = once && out && out.kind !== 'error' && out.kind !== 'unassigned';
  return (
    <form
      className="request-form"
      method="post"
      autoComplete="off"
      onInput={() => set(undefined)}
      onSubmit={(event) => {
        event.preventDefault();
        if (pending || done) return;
        const form = event.currentTarget;
        let values;
        try {
          values = input(form, base);
        } catch {
          set({ kind: 'error', status: 400 });
          return;
        }
        if (confirm && !window.confirm(confirm)) return;
        start(async () => {
          const response = await submit(formKey, values);
          set(response);
          if (response.kind === 'saved' && String(base.op).endsWith('-create'))
            form.reset();
        });
      }}
    >
      <fieldset disabled={pending} className="admin-fields">
        {children}
      </fieldset>
      <button
        className={
          ['remove', 'delete', 'deleteReport'].includes(String(base.op))
            ? 'action admin-delete'
            : 'action'
        }
        type="submit"
        disabled={pending || done}
      >
        {pending ? t('Working…', 'جارٍ التنفيذ…') : label}
      </button>
      {out && <Result lang={lang} out={out} />}
    </form>
  );
}
