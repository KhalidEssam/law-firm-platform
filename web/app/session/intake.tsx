import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { Scale } from 'lucide-react';
import { Intro, Reading } from '@/components/public';
import { language } from '@/lib/locale';
import { translate } from '@/lib/content';
import { isolatedContext, serviceView } from '@/lib/auth/web-session';
import { submissionAccess } from '@/lib/auth/application-sessions';
import { destination, type LegalAction } from '@/lib/auth/legal';
import { Change } from './changes';
import styles from './customer.module.css';

export async function Intake({
  action,
  id,
}: {
  action?: LegalAction;
  id?: string;
}) {
  const ctx = await isolatedContext();
  if (!ctx?.settings.submissions) notFound();
  if (!ctx.token) redirect('/session');
  const lang = await language(),
    tr = translate(lang);
  const titles = {
    consult: tr('Request a consultation', 'طلب استشارة'),
    draft: tr('Draft a legal opinion request', 'مسودة طلب رأي قانوني'),
    revise: tr('Edit draft', 'تعديل المسودة'),
    submit: tr('Submit legal opinion request', 'تقديم طلب رأي قانوني'),
    litigation: tr('Open a litigation case', 'فتح قضية'),
    call: tr('Request a call', 'طلب مكالمة'),
  };
  const access = await submissionAccess(ctx.settings, ctx.token);
  if (!access.ok && access.error === 'expired') redirect('/session/expired');
  const options = access.ok ? access.data : [];
  const view = id ? await serviceView('opinions', 1, id) : null;
  const draft = view?.ok && 'draft' in view.data ? view.data.draft : null;
  const selected = options.find((v) => v.action === action);
  const available = (row: typeof selected) =>
    !row?.covered
      ? tr('Coverage unavailable', 'الخدمة غير متاحة')
      : row.remaining === null
        ? tr('Unlimited', 'غير محدود')
        : row.remaining +
          ' ' +
          (row.action === 'call'
            ? tr('minutes remaining', 'دقيقة متبقية')
            : tr('requests remaining', 'طلب متبقٍ'));
  const field = (
    name: string,
    label: string,
    min: number,
    max: number,
    value?: string,
  ) => {
    const props = {
      name,
      minLength: min,
      maxLength: max,
      required: true,
      defaultValue: value,
      dir: 'auto',
    };
    return (
      <label>
        {label} ({min}–{max})
        {max > 200 ? <textarea rows={5} {...props} /> : <input {...props} />}
      </label>
    );
  };
  const sensitive = action === 'submit' || action === 'litigation';
  return (
    <>
      <Intro
        icon={Scale}
        title={
          action
            ? titles[action]
            : tr('Request a legal service', 'طلب خدمة قانونية')
        }
        text={
          action
            ? available(selected)
            : tr(
                'Check what your membership covers and choose a service.',
                'راجع الخدمات المتاحة في عضويتك واختر خدمة.',
              )
        }
      />
      <Reading>
        {!access.ok || (action && (!selected?.allowed || (id && !draft))) ? (
          <p role="alert">
            {tr(
              'This request is unavailable. Check your allowance, access and draft status.',
              'الطلب غير متاح. راجع الحصة والصلاحيات وحالة المسودة.',
            )}
          </p>
        ) : !action ? (
          <nav className={styles.links}>
            {options
              .filter((r) => !['revise', 'submit'].includes(r.action))
              .map((r) =>
                r.allowed ? (
                  <Link
                    key={r.action}
                    prefetch={false}
                    href={'/session/' + destination[r.action] + '/new'}
                  >
                    <Scale />
                    <span>
                      {titles[r.action]}
                      <small className={styles.hint}>{available(r)}</small>
                    </span>
                  </Link>
                ) : (
                  <p key={r.action}>
                    {titles[r.action]} · {tr('Unavailable', 'غير متاح')} ·{' '}
                    {available(r)}
                  </p>
                ),
              )}
          </nav>
        ) : (
          <Change
            op={action}
            target={id}
            rev={draft?.version}
            stage={sensitive ? 'start' : 'submit'}
            lang={lang}
            label={
              sensitive
                ? tr('Verify identity and review', 'تحقق من الهوية وراجع الطلب')
                : action === 'draft' || action === 'revise'
                  ? tr('Save draft', 'حفظ المسودة')
                  : tr('Send request', 'إرسال الطلب')
            }
          >
            {action === 'consult' && (
              <label>
                {tr('Consultation type', 'نوع الاستشارة')}
                <select name="consultationType">
                  <option value="general">{tr('General', 'عامة')}</option>
                  <option value="contract_review">
                    {tr('Contract review', 'مراجعة عقد')}
                  </option>
                  <option value="legal_advice">
                    {tr('Legal advice', 'مشورة قانونية')}
                  </option>
                </select>
              </label>
            )}
            {action === 'litigation' && (
              <>
                <label>
                  {tr('Case type', 'نوع القضية')}
                  <select name="caseType">
                    {[
                      'civil',
                      'criminal',
                      'commercial',
                      'labor',
                      'family',
                      'administrative',
                      'real_estate',
                      'insurance',
                      'intellectual_property',
                    ].map((v, i) => (
                      <option key={v} value={v}>
                        {tr(
                          v.replaceAll('_', ' '),
                          [
                            'مدنية',
                            'جنائية',
                            'تجارية',
                            'عمالية',
                            'أسرية',
                            'إدارية',
                            'عقارية',
                            'تأمين',
                            'ملكية فكرية',
                          ][i],
                        )}
                      </option>
                    ))}
                  </select>
                </label>
                {field('title', tr('Case title', 'عنوان القضية'), 10, 200)}
              </>
            )}
            {['consult', 'draft', 'revise'].includes(action) &&
              field(
                'subject',
                tr('Subject', 'الموضوع'),
                10,
                200,
                draft?.subject,
              )}
            {(action === 'consult' || action === 'litigation') &&
              field('description', tr('Description', 'الوصف'), 50, 1500)}
            {(action === 'draft' || action === 'revise') && (
              <>
                <p>
                  {tr(
                    'Saving a draft uses no allowance. Final submission uses one request.',
                    'حفظ المسودة لا يستهلك الحصة. التقديم النهائي يستهلك طلبًا واحدًا.',
                  )}
                </p>
                <label>
                  {tr('Opinion type', 'نوع الرأي')}
                  <select name="opinionType" defaultValue={draft?.opinionType}>
                    {[
                      'legal_analysis',
                      'contract_review',
                      'compliance_opinion',
                      'due_diligence',
                      'litigation_risk',
                      'regulatory_opinion',
                      'custom',
                    ].map((v, i) => (
                      <option key={v} value={v}>
                        {tr(
                          v.replaceAll('_', ' '),
                          [
                            'تحليل قانوني',
                            'مراجعة عقد',
                            'امتثال',
                            'فحص نافي للجهالة',
                            'مخاطر التقاضي',
                            'رأي تنظيمي',
                            'مخصص',
                          ][i],
                        )}
                      </option>
                    ))}
                  </select>
                </label>
                {field(
                  'country',
                  tr('Country', 'الدولة'),
                  2,
                  80,
                  draft?.country,
                )}
                {field(
                  'legalQuestion',
                  tr('Legal question', 'السؤال القانوني'),
                  50,
                  500,
                  draft?.legalQuestion,
                )}
                {field(
                  'backgroundContext',
                  tr('Background', 'الخلفية'),
                  100,
                  700,
                  draft?.backgroundContext,
                )}
                {field(
                  'relevantFacts',
                  tr('Relevant facts', 'الوقائع'),
                  100,
                  700,
                  draft?.relevantFacts,
                )}
              </>
            )}
            {action === 'submit' && draft && (
              <>
                <h2>{draft.subject}</h2>
                {[
                  draft.country,
                  draft.opinionType,
                  draft.legalQuestion,
                  draft.backgroundContext,
                  draft.relevantFacts,
                ].map((v, i) => (
                  <p dir="auto" key={i}>
                    {v}
                  </p>
                ))}
              </>
            )}
            {action === 'call' &&
              field(
                'purpose',
                tr('Purpose of call', 'الغرض من المكالمة'),
                10,
                1000,
              )}
            {sensitive && (
              <p>
                {tr(
                  'After verification, confirm to use one request.',
                  'بعد التحقق، أكّد لاستهلاك طلب واحد.',
                )}
              </p>
            )}
            {(action === 'call' || action === 'consult') && (
              <label>
                <input name="confirm" required type="checkbox" value="yes" />
                {action === 'call'
                  ? tr(
                      'I understand minutes are reserved at scheduling and counted on completion.',
                      'أفهم أن الدقائق تُحجز عند الجدولة وتُحتسب بعد انتهاء المكالمة.',
                    )
                  : tr(
                      'Use one consultation from my allowance.',
                      'خصم استشارة واحدة من حصتي.',
                    )}
              </label>
            )}
          </Change>
        )}
        <nav className={styles.links}>
          <Link href="/session/quotas" prefetch={false}>
            {tr('Service allowances', 'حصص الخدمات')}
          </Link>
          <Link href="/session/dashboard" prefetch={false}>
            {tr('My dashboard', 'لوحة حسابي')}
          </Link>
        </nav>
      </Reading>
    </>
  );
}
