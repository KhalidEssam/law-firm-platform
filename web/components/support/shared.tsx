import { translate, type Language } from '@/lib/content';
import { term } from '@/components/records/shared';
import type { Row, Query } from '@/lib/support/contracts';

export function Failure({
  lang,
  status,
  path,
}: {
  lang: Language;
  status: number;
  path: string;
}) {
  const t = translate(lang);
  return (
    <div role="alert" className="portal-box">
      <p>
        {status === 400
          ? t(
              'Check the filters and use a valid date range of up to 366 days.',
              'تحقق من عوامل التصفية واختر فترة صحيحة لا تتجاوز ٣٦٦ يومًا.',
            )
          : status === 404
            ? t(
                'This ticket or workload is unavailable.',
                'هذه التذكرة أو بيانات عبء العمل غير متاحة.',
              )
            : status === 429
              ? t(
                  'Please wait a few minutes before trying again.',
                  'انتظر بضع دقائق قبل المحاولة مرة أخرى.',
                )
              : t(
                  'We could not load support data.',
                  'تعذر تحميل بيانات الدعم.',
                )}
      </p>
      <a className="text-link" href={path}>
        {status === 400
          ? t('Reset filters', 'إعادة ضبط التصفية')
          : status === 404
            ? t('Back to queue', 'العودة إلى القائمة')
            : t('Try again', 'إعادة المحاولة')}
      </a>
    </div>
  );
}
export function Flags({ lang, row }: { lang: Language; row: Row }) {
  return (
    <div className="desk-flags">
      <span
        className={
          'state-tag ' +
          (['closed', 'resolved'].includes(row.status) ? 'done' : '')
        }
      >
        {term(lang, row.status)}
      </span>
      {row.isOverdue && (
        <strong className="desk-overdue">{term(lang, 'overdue')}</strong>
      )}
    </div>
  );
}
export function Dates({ lang, q }: { lang: Language; q: Query }) {
  const t = translate(lang);
  return (
    <>
      {(['fromDate', 'toDate'] as const).map((key) => (
        <label className="request-field" key={key}>
          {key === 'fromDate'
            ? t('Created from', 'تاريخ الإنشاء من')
            : t('Through', 'إلى')}
          <input
            type="date"
            dir="ltr"
            name={key}
            defaultValue={typeof q[key] === 'string' ? q[key] : ''}
          />
        </label>
      ))}
    </>
  );
}
export function AgentField({
  lang,
  value,
  assign = false,
}: {
  lang: Language;
  value?: string;
  assign?: boolean;
}) {
  const t = translate(lang);
  return (
    <label className="request-field">
      {t('Agent ID', 'معرّف موظف الدعم')}
      <input
        required
        name={assign ? 'assignedTo' : 'agent'}
        type="text"
        dir="ltr"
        autoComplete="off"
        minLength={36}
        maxLength={36}
        defaultValue={value}
        pattern="[a-fA-F0-9]{8}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{12}"
      />
      <small>
        {t(
          'Use the 36-character ID of a support agent.',
          'استخدم معرّف موظف الدعم المكوّن من ٣٦ حرفًا.',
        )}
      </small>
    </label>
  );
}
