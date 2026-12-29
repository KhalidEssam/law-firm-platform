import { ArrowDown, FileText } from 'lucide-react';
import { translate, type Language } from '@/lib/content';
import { term } from '@/components/records/shared';
import { when } from '@/components/portal/queues';
import { read, type Staff } from '@/lib/support/context';
import { actions, priorities } from '@/lib/support/contracts';
import { revision } from '@/lib/support/api';
import { Flags, AgentField, Failure } from './shared';
import { Controls } from './controls';

export async function Ticket({
  lang,
  ctx,
  id,
}: {
  lang: Language;
  ctx: Staff;
  id: string;
}) {
  const t = translate(lang),
    path = '/support/tickets/' + id;
  const result = await read(ctx.api.detail(id));
  if (!result.ok)
    return (
      <Failure
        lang={lang}
        status={result.status}
        path={result.status === 404 ? '/support/queue' : path}
      />
    );
  const r = result.data;
  const files = await read(ctx.api.files(r));
  if (!files.ok && files.status === 404)
    return <Failure lang={lang} status={404} path="/support/queue" />;
  const { rights, self, formKey } = ctx;
  const options = actions(rights, self, r);
  const assigned =
    r.assignedTo === self
      ? t('Assigned to me', 'مسندة إليّ')
      : r.isAssigned
        ? t('Assigned', 'مسندة')
        : t('Unassigned', 'غير مسندة');
  return (
    <>
      <div className="portal-line desk-title">
        <div>
          <small>
            <bdi>{r.ticketNumber}</bdi>
          </small>
          <h2>
            <bdi>{r.subject}</bdi>
          </h2>
        </div>
        <Flags lang={lang} row={r} />
      </div>
      {options.length > 0 && (
        <a className="text-link desk-jump" href="#ticket-actions">
          {t('Ticket actions', 'إجراءات التذكرة')}
          <ArrowDown size={16} />
        </a>
      )}
      <div className="matter-grid">
        <div>
          <section className="portal-box">
            <h2>{t('Request details', 'تفاصيل الطلب')}</h2>
            <p className="desk-description">
              <bdi>{r.description}</bdi>
            </p>
            <dl className="facts">
              <div>
                <dt>{t('Category', 'الفئة')}</dt>
                <dd>{term(lang, r.category)}</dd>
              </div>
              <div>
                <dt>{t('Priority', 'الأولوية')}</dt>
                <dd>
                  <span className={'desk-priority ' + r.priority}>
                    {term(lang, r.priority)}
                  </span>
                </dd>
              </div>
              <div>
                <dt>{t('Assignment', 'الإسناد')}</dt>
                <dd>
                  {assigned}
                  {rights.supervisor && r.assignedTo && (
                    <a
                      className="text-link"
                      href={'/support/workload?agent=' + r.assignedTo}
                    >
                      {t('View agent workload', 'عرض عبء عمل الموظف')}
                    </a>
                  )}
                </dd>
              </div>
              <div>
                <dt>{t('Created', 'تاريخ الإنشاء')}</dt>
                <dd>{when(lang, r.createdAt)}</dd>
              </div>
              <div>
                <dt>{t('Updated', 'آخر تحديث')}</dt>
                <dd>{when(lang, r.updatedAt)}</dd>
              </div>
              {r.resolvedAt && (
                <div>
                  <dt>{t('Resolved', 'تاريخ الحل')}</dt>
                  <dd>{when(lang, r.resolvedAt)}</dd>
                </div>
              )}
            </dl>
          </section>
          <section className="portal-box files">
            <h2>{t('Attachments', 'المرفقات')}</h2>
            <p>
              {t(
                'Staff view. File names may include internal material.',
                'عرض الموظفين. قد تتضمن أسماء الملفات معلومات داخلية.',
              )}
            </p>
            {!files.ok ? (
              <Failure lang={lang} status={files.status} path={path} />
            ) : files.data.length ? (
              files.data.map((f, i) => (
                <div key={i} className="desk-file">
                  <FileText size={20} />
                  <div>
                    <bdi>{f.fileName}</bdi>
                    <br />
                    <small>
                      {when(lang, f.uploadedAt)} ·{' '}
                      {f.isVerified
                        ? t('Verified', 'تم التحقق')
                        : t('Unverified', 'غير متحقق منه')}
                    </small>
                  </div>
                </div>
              ))
            ) : (
              <p>{t('No attachments.', 'لا توجد مرفقات.')}</p>
            )}
          </section>
        </div>
        <aside
          id="ticket-actions"
          tabIndex={-1}
          className="portal-box next-steps"
        >
          <h2>{t('Ticket actions', 'إجراءات التذكرة')}</h2>
          <Controls
            {...{ id, lang, formKey }}
            key={id}
            options={options}
            revision={revision(r)}
            assigned={r.isAssigned}
            agentField={<AgentField lang={lang} assign />}
            priorityField={
              <label className="request-field">
                {t('New priority', 'الأولوية الجديدة')}
                <select required name="priority" defaultValue="">
                  <option value="" disabled>
                    {t('Select priority', 'اختر الأولوية')}
                  </option>
                  {priorities.options
                    .filter((p) => p !== r.priority)
                    .map((p) => (
                      <option key={p} value={p}>
                        {term(lang, p)}
                      </option>
                    ))}
                </select>
              </label>
            }
          />
        </aside>
      </div>
    </>
  );
}
