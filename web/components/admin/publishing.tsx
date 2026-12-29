import { z } from 'zod';
import { translate } from '@/lib/content';
import { types } from '@/lib/admin/access';
import { routes, rules, templates } from '@/lib/admin/api';
import {
  rule,
  template,
  strategies,
  count,
  type Rule,
  type Template,
} from '@/lib/admin/contracts';
import type { Props } from '@/lib/admin/context';
import { read } from '@/lib/support/context';
import { when } from '../portal/queues';
import { Form, Message } from './form';
import {
  Row,
  Stats,
  Field,
  Panel,
  Filter,
  Data,
  label,
  paramsOf,
} from './shared';

type Base = Omit<Props, 'query'>;
function RuleFields({ lang, row }: { lang: Props['lang']; row?: Rule }) {
  const t = translate(lang),
    c = row?.conditions,
    p = row?.targetProviders;
  const list = (name: string, title: string, value?: string[]) => (
    <Field
      name={name}
      title={title}
      value={value?.join(', ')}
      optional
      format="list"
      max={5100}
    />
  );
  return (
    <>
      <Field
        name="name"
        title={t('Rule name', 'اسم القاعدة')}
        value={row?.name}
        max={150}
      />
      <Field
        name="priority"
        title={t('Priority', 'الأولوية')}
        type="number"
        max={10000}
        value={row?.priority ?? 0}
      />
      <Field
        name="requestType"
        title={t('Request type', 'نوع الطلب')}
        options={types}
        lang={lang}
        value={row?.requestType}
      />
      <Field
        name="routingStrategy"
        title={t('Strategy', 'الاستراتيجية')}
        options={strategies}
        lang={lang}
        value={row?.routingStrategy}
      />
      <p className="span">
        {t(
          'Separate list entries with commas. Leave filters blank to match all. A specialized rule requires provider specializations.',
          'افصل عناصر القائمة بفواصل. اترك المرشحات فارغة لمطابقة الجميع. تتطلب قاعدة التخصص تحديد تخصصات مقدمي الخدمة.',
        )}
      </p>
      <strong className="span">{t('Request conditions', 'شروط الطلب')}</strong>
      {list('conditions.categories', t('Categories', 'الفئات'), c?.categories)}
      {list(
        'conditions.excludeCategories',
        t('Excluded categories', 'الفئات المستبعدة'),
        c?.excludeCategories,
      )}
      {list(
        'conditions.urgencies',
        t('Urgency levels', 'درجات الاستعجال'),
        c?.urgencies,
      )}
      {list(
        'conditions.subscriberTiers',
        t('Membership tiers', 'فئات العضوية'),
        c?.subscriberTiers,
      )}
      {list(
        'conditions.regions',
        t('Request regions', 'مناطق الطلب'),
        c?.regions,
      )}
      {list(
        'conditions.specializations',
        t('Request specializations', 'تخصصات الطلب'),
        c?.specializations,
      )}
      <Field
        name="conditions.minAmount"
        title={t('Minimum amount', 'الحد الأدنى للمبلغ')}
        optional
        type="number"
        format="decimal"
        max={1e12}
        value={c?.minAmount}
      />
      <Field
        name="conditions.maxAmount"
        title={t('Maximum amount', 'الحد الأقصى للمبلغ')}
        optional
        type="number"
        format="decimal"
        max={1e12}
        value={c?.maxAmount}
      />
      <strong className="span">
        {t('Eligible providers', 'مقدمو الخدمة المؤهلون')}
      </strong>
      {list(
        'targetProviders.providerIds',
        t('Provider IDs', 'معرّفات مقدمي الخدمة'),
        p?.providerIds,
      )}
      {list(
        'targetProviders.excludeProviderIds',
        t('Excluded provider IDs', 'المعرّفات المستبعدة'),
        p?.excludeProviderIds,
      )}
      {list(
        'targetProviders.specializations',
        t('Provider specializations', 'تخصصات مقدمي الخدمة'),
        p?.specializations,
      )}
      {list(
        'targetProviders.regions',
        t('Provider regions', 'مناطق مقدمي الخدمة'),
        p?.regions,
      )}
      <Field
        name="targetProviders.minRating"
        title={t('Minimum rating', 'الحد الأدنى للتقييم')}
        optional
        type="number"
        format="decimal"
        min={1}
        max={5}
        value={p?.minRating}
      />
      <Field
        name="targetProviders.maxActiveRequests"
        title={t('Maximum active requests', 'أقصى عدد للطلبات النشطة')}
        optional
        type="number"
        min={1}
        max={10000}
        value={p?.maxActiveRequests}
      />
      <Field
        name="targetProviders.minExperienceYears"
        title={t('Minimum years of experience', 'الحد الأدنى لسنوات الخبرة')}
        optional
        type="number"
        value={p?.minExperienceYears}
      />
      <Field
        name="targetProviders.requireCertification"
        title={t('Certification requirement', 'شرط الاعتماد')}
        optional
        options={['true', 'false']}
        format="boolean"
        lang={lang}
        value={p?.requireCertification?.toString()}
      />
    </>
  );
}
function TemplateFields({
  lang,
  row,
}: {
  lang: Props['lang'];
  row?: Template;
}) {
  const t = translate(lang);
  return (
    <>
      {!row && (
        <>
          <Field
            name="code"
            root
            dir="ltr"
            title={t('Template code', 'رمز القالب')}
            max={64}
            hint={t(
              'Start with a lowercase letter, then use lowercase letters, digits or underscores.',
              'ابدأ بحرف إنجليزي صغير واستخدم أحرفًا صغيرة وأرقامًا وشرطة سفلية.',
            )}
          />
          <Field
            name="channel"
            root
            title={t('Channel', 'القناة')}
            options={['in_app', 'email']}
            lang={lang}
          />
        </>
      )}
      <Field
        name="name"
        wide
        title={t('Template name', 'اسم القالب')}
        value={row?.name}
        max={120}
      />
      <div className="admin-copy span">
        <div>
          <Field
            name="subject"
            title={t('English subject', 'الموضوع بالإنجليزية')}
            value={row?.subject}
            dir="ltr"
            optional={!row?.subject}
            max={200}
          />
          <Field
            name="body"
            title={t('English body', 'النص بالإنجليزية')}
            value={row?.body}
            dir="ltr"
            rows={4}
            max={6000}
          />
        </div>
        <div>
          <Field
            name="subjectAr"
            title={t('Arabic subject', 'الموضوع بالعربية')}
            value={row?.subjectAr}
            dir="rtl"
            optional={!row?.subjectAr}
            max={200}
          />
          <Field
            name="bodyAr"
            title={t('Arabic body', 'النص بالعربية')}
            value={row?.bodyAr}
            dir="rtl"
            rows={4}
            max={6000}
          />
        </div>
      </div>
      <Field
        name="variables"
        title={t(
          'Advanced variable definitions (JSON)',
          'تعريفات المتغيرات المتقدمة (JSON)',
        )}
        value={
          row?.variables.some(
            (v) => !v.required || v.defaultValue || v.description,
          )
            ? JSON.stringify(row.variables, null, 2)
            : ''
        }
        dir="ltr"
        rows={2}
        format="json"
        optional
        max={40000}
        hint={t(
          'Use {{name}} in the text. Leave this box blank to make every variable required.',
          'استخدم {{name}} في النص. اترك هذا الحقل فارغًا لجعل كل المتغيرات إلزامية.',
        )}
      />
    </>
  );
}
function Values({
  lang,
  root = false,
}: {
  lang: Props['lang'];
  root?: boolean;
}) {
  const t = translate(lang);
  return (
    <Field
      name="variables"
      root={root}
      title={t('Variable values', 'قيم المتغيرات')}
      format="pairs"
      dir="ltr"
      optional
      rows={3}
      max={18000}
      hint={t(
        'One per line, for example name=Omar',
        'أدخل قيمة في كل سطر مثل name=Omar',
      )}
    />
  );
}
function Entry({ ctx, lang, row }: { row: Rule | Template } & Base) {
  const t = translate(lang),
    isRule = 'requestType' in row,
    area = isRule ? 'routing' : 'template';
  const { id, version, isActive } = row,
    props = { lang, formKey: ctx.formKey };
  const toggle = isActive
    ? t('Deactivate', 'إلغاء التفعيل')
    : t('Publish', 'نشر');
  const remove = t('Delete draft', 'حذف المسودة');
  return (
    <Row
      title={<bdi>{row.name}</bdi>}
      tag={isActive ? t('Published', 'منشور') : t('Draft', 'مسودة')}
      detail={
        <>
          {isRule ? (
            [
              label(lang, row.requestType),
              label(lang, row.routingStrategy),
              t('Priority', 'الأولوية') + ' ' + row.priority,
            ].join(' · ')
          ) : (
            <>
              <bdi>{row.code}</bdi> · {label(lang, row.channel)}
            </>
          )}{' '}
          · {t('Version', 'الإصدار')} {version} · {when(lang, row.updatedAt)}
        </>
      }
    >
      <Panel title={t('Review details', 'مراجعة التفاصيل')}>
        <small>
          <bdi>{id}</bdi>
        </small>
        {isRule ? (
          <fieldset disabled className="admin-fields">
            <RuleFields lang={lang} row={row} />
          </fieldset>
        ) : (
          <>
            <div className="admin-preview">
              <p lang="en" dir="ltr">
                <b>{row.subject}</b>
                <br />
                {row.body}
              </p>
              <p lang="ar" dir="rtl">
                <b>{row.subjectAr}</b>
                <br />
                {row.bodyAr}
              </p>
            </div>
            {row.variables.map((v) => (
              <div key={v.name}>
                <bdi>{v.name}</bdi> ·{' '}
                {v.required ? t('Required', 'مطلوب') : t('Optional', 'اختياري')}{' '}
                {v.description} {v.defaultValue}
              </div>
            ))}
          </>
        )}
      </Panel>
      {!isRule && ctx.can('template:render') && (
        <Panel title={t('Preview with values', 'معاينة بالقيم')}>
          <Form
            {...props}
            base={{ op: 'render', id, version }}
            label={t('Render preview', 'عرض المعاينة')}
          >
            <Values lang={lang} root />
          </Form>
        </Panel>
      )}
      {!isActive && ctx.can(area + ':update') && (
        <Panel title={t('Edit draft', 'تعديل المسودة')}>
          <Form
            {...props}
            base={{
              op: isRule ? 'rule-update' : 'template-update',
              id,
              version,
            }}
            label={t('Save changes', 'حفظ التغييرات')}
          >
            {isRule ? (
              <RuleFields lang={lang} row={row} />
            ) : (
              <TemplateFields lang={lang} row={row} />
            )}
          </Form>
        </Panel>
      )}
      <div className="admin-buttons">
        {ctx.can(area + ':activate') && (
          <Form
            {...props}
            base={{
              op: isActive ? 'deactivate' : 'activate',
              area,
              id,
              version,
            }}
            label={toggle}
            confirm={toggle + ' · ' + row.name + ' · ' + version + '?'}
          />
        )}
        {!isActive && ctx.can(area + ':delete') && (
          <Form
            {...props}
            base={{ op: 'delete', area, id, version }}
            label={remove}
            confirm={remove + ' · ' + row.name + '?'}
          />
        )}
      </div>
    </Row>
  );
}
async function RuleStats({ ctx, lang }: Base) {
  const t = translate(lang),
    res = await read(
      ctx.send(
        routes + '/stats',
        z.object({
          stats: z.object({ totalRules: count, activeRules: count }),
        }),
      ),
    );
  if (!res.ok) return <Message lang={lang} status={res.status} />;
  return (
    <Stats
      items={[
        [t('Routing rules', 'قواعد التوجيه'), res.data.stats.totalRules],
        [t('Active rules', 'قواعد نشطة'), res.data.stats.activeRules],
      ]}
    />
  );
}
export async function Publishing({
  ctx,
  query,
  lang,
  isRule,
}: Props & { isRule: boolean }) {
  const area = isRule ? 'routing' : 'template',
    t = translate(lang),
    props = { lang, formKey: ctx.formKey };
  const options = isRule ? types : ['in_app', 'email'];
  const filters = {
    search: query.search?.trim().slice(0, 100),
    isActive: ['true', 'false'].includes(query.isActive || '')
      ? query.isActive
      : undefined,
    [isRule ? 'requestType' : 'channel']: options.some((o) => o === query.kind)
      ? query.kind
      : undefined,
  };
  const params = paramsOf(query, filters);
  const result = ctx.can(area + ':read')
    ? isRule
      ? await read(
          ctx.send(
            rules + params,
            z
              .object({ rules: rule.array(), total: count })
              .transform((v) => ({ items: v.rules, total: v.total })),
          ),
        )
      : await read(
          ctx.send(
            templates + params,
            z
              .object({
                success: z.literal(true),
                data: template.array(),
                pagination: z.object({ total: count }),
              })
              .transform((v) => ({ items: v.data, total: v.pagination.total })),
          ),
        )
    : null;
  return (
    <>
      {isRule && ctx.can('routing:statistics') && (
        <RuleStats ctx={ctx} lang={lang} />
      )}
      {ctx.can(area + ':create') && (
        <Panel
          title={
            isRule
              ? t('New routing rule', 'قاعدة توجيه جديدة')
              : t('New template', 'قالب جديد')
          }
          open={!result}
        >
          <Form
            {...props}
            base={{ op: isRule ? 'rule-create' : 'template-create' }}
            label={t('Save draft', 'حفظ المسودة')}
          >
            {isRule ? (
              <RuleFields lang={lang} />
            ) : (
              <TemplateFields lang={lang} />
            )}
          </Form>
        </Panel>
      )}
      {isRule && ctx.can('routing:test') && (
        <Panel title={t('Test routing', 'اختبار التوجيه')}>
          <Form
            {...props}
            base={{ op: 'test' }}
            label={t('Find match', 'البحث عن مطابقة')}
          >
            <Field
              name="requestType"
              title={t('Request type', 'نوع الطلب')}
              options={types}
              lang={lang}
            />
            <Field name="category" title={t('Category', 'الفئة')} optional />
            <Field name="urgency" title={t('Urgency', 'الاستعجال')} optional />
            <Field
              name="subscriberTier"
              title={t('Membership tier', 'فئة العضوية')}
              optional
            />
            <Field name="region" title={t('Region', 'المنطقة')} optional />
            <Field
              name="amount"
              title={t('Amount', 'المبلغ')}
              type="number"
              format="decimal"
              max={1e12}
              optional
            />
            <Field
              name="specializations"
              title={t(
                'Specializations, comma separated',
                'التخصصات مفصولة بفواصل',
              )}
              format="list"
              max={5100}
              optional
            />
          </Form>
        </Panel>
      )}
      {result && (
        <>
          <Filter
            lang={lang}
            reset={isRule ? 'routing' : 'templates'}
            fields={
              <>
                <Field
                  name="search"
                  title={t('Search', 'بحث')}
                  optional
                  value={filters.search}
                />
                <Field
                  name="kind"
                  title={
                    isRule
                      ? t('Request type', 'نوع الطلب')
                      : t('Channel', 'القناة')
                  }
                  value={query.kind}
                  options={options}
                  optional
                  lang={lang}
                />
                <Field
                  name="isActive"
                  optionLabels={{
                    true: t('Published', 'منشور'),
                    false: t('Draft', 'مسودة'),
                  }}
                  title={t('Status', 'الحالة')}
                  value={filters.isActive}
                  options={['true', 'false']}
                  optional
                  lang={lang}
                />
              </>
            }
          />
          <Data<Rule | Template> lang={lang} query={query} result={result}>
            {(r) => (
              <Entry
                key={r.id + ':' + r.version}
                row={r}
                ctx={ctx}
                lang={lang}
              />
            )}
          </Data>
        </>
      )}
    </>
  );
}
export function Dispatch({ ctx, lang }: Base) {
  const t = translate(lang);
  return (
    <>
      {['send', 'send-templated']
        .filter((op) => ctx.can('notification:' + op))
        .map((op, i) => (
          <Panel
            key={op}
            open={!i}
            title={
              op === 'send'
                ? t('Direct notification', 'إشعار مباشر')
                : t('Published template', 'قالب منشور')
            }
          >
            <Form
              lang={lang}
              formKey={ctx.formKey}
              base={{ op }}
              label={t('Send notification', 'إرسال الإشعار')}
              confirm={t(
                'Send this notification to the specified account now?',
                'هل تريد إرسال الإشعار الآن إلى الحساب المحدد؟',
              )}
            >
              <Field
                name="userId"
                title={t('Recipient account ID', 'معرّف حساب المستلم')}
                wide
                dir="ltr"
              />
              <Field
                name="relatedEntityType"
                title={t('Related request type', 'نوع الطلب المرتبط')}
                optional
                options={types}
                lang={lang}
              />
              <Field
                name="relatedEntityId"
                title={t('Related request ID', 'معرّف الطلب المرتبط')}
                optional
                dir="ltr"
              />
              <small className="span">
                {t(
                  'To link a request, enter both its type and ID. Otherwise leave both blank.',
                  'لربط الإشعار بطلب، أدخل نوع الطلب ومعرّفه معًا أو اترك الحقلين فارغين.',
                )}
              </small>
              {op === 'send' ? (
                <>
                  <div className="admin-copy span">
                    <div>
                      <Field
                        name="title"
                        title={t('English title', 'العنوان بالإنجليزية')}
                        max={200}
                        dir="ltr"
                      />
                      <Field
                        name="message"
                        title={t('English message', 'الرسالة بالإنجليزية')}
                        rows={4}
                        max={6000}
                        dir="ltr"
                      />
                    </div>
                    <div>
                      <Field
                        name="titleAr"
                        title={t('Arabic title', 'العنوان بالعربية')}
                        optional
                        max={200}
                        dir="rtl"
                      />
                      <Field
                        name="messageAr"
                        title={t('Arabic message', 'الرسالة بالعربية')}
                        optional
                        rows={4}
                        max={6000}
                        dir="rtl"
                      />
                    </div>
                  </div>
                </>
              ) : (
                <>
                  <Field
                    name="templateCode"
                    title={t('Published template code', 'رمز القالب المنشور')}
                    max={64}
                    dir="ltr"
                  />
                  <Values lang={lang} />
                </>
              )}
            </Form>
          </Panel>
        ))}
    </>
  );
}
