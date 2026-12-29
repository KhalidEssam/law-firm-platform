import Link from 'next/link';
import { ArrowDown, CalendarDays, FileText, Video } from 'lucide-react';
import { translate, type Language } from '@/lib/content';
import { facts } from '@/components/portal/detail';
import { Status, Unavailable, service, when } from '@/components/portal/queues';
import { load, type Professional } from '@/lib/work/context';
import { choices, revision, routes } from '@/lib/work/access';
import { meeting, reference } from '@/lib/portal/records';
import type { Kind } from '@/lib/portal/access';
import { Forms } from './forms';

export async function Assignment({
  ctx,
  lang,
  kind,
  id,
  missed,
}: {
  ctx: Professional;
  lang: Language;
  kind: Kind;
  id: string;
  missed: boolean;
}) {
  const t = translate(lang);
  const path = '/work/' + routes[kind] + '/' + id;
  const result = await load(ctx.api.detail(kind, id));
  if (!result.ok)
    return (
      <Unavailable
        lang={lang}
        status={result.status}
        path={result.status === 404 ? '/work/assignments' : path}
      />
    );
  const r = result.data,
    tasks = choices(kind, r, ctx.grants);
  const files =
    kind === 'opinions' || kind === 'litigation'
      ? await load(ctx.api.files(kind, r))
      : null;
  if (files && !files.ok && files.status === 404)
    return <Unavailable lang={lang} status={404} path="/work/assignments" />;
  return (
    <>
      <div className="portal-line work-title">
        <div>
          <small>
            {service(kind)[lang].title} · <bdi>{reference(r)}</bdi>
          </small>
          <h2>
            <bdi>{r.subject || r.title || service(kind)[lang].title}</bdi>
          </h2>
        </div>
        <Status lang={lang} r={r} professional />
      </div>
      {(tasks.length > 0 || kind === 'calls') && (
        <a href="#next-steps" className="text-link steps-jump">
          {t('Go to next steps', 'الانتقال إلى الخطوات التالية')}
          <ArrowDown size={16} />
        </a>
      )}
      <div className="matter-grid">
        <div>
          {facts(lang, r, kind, true)}
          {files && (
            <section className="portal-box files">
              <h2>{t('Documents', 'المستندات')}</h2>
              {!files.ok ? (
                <Unavailable lang={lang} status={files.status} path={path} />
              ) : files.data.length ? (
                files.data.map((f, i) => (
                  <div className="work-file" key={i}>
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
                <p>{t('No documents to show.', 'لا توجد مستندات لعرضها.')}</p>
              )}
            </section>
          )}
        </div>
        <aside className="portal-box next-steps" id="next-steps" tabIndex={-1}>
          <h2>{t('Next steps', 'الخطوات التالية')}</h2>
          {r.updatedAt && (
            <p>
              <small>
                {t('Updated', 'آخر تحديث')} · {when(lang, r.updatedAt)}
              </small>
            </p>
          )}
          {kind === 'calls' && (
            <>
              {missed && (
                <p role="alert">
                  {t('This meeting is unavailable.', 'هذا الاجتماع غير متاح.')}
                </p>
              )}
              {meeting(r) ? (
                <a className="action" href={path + '/join'}>
                  <Video size={18} />
                  {t('Join call', 'الانضمام للمكالمة')}
                </a>
              ) : (
                ['scheduled', 'rescheduled', 'in_progress'].includes(
                  r.status,
                ) && (
                  <p>
                    {t(
                      'Reload from 15 minutes before the appointment to check for a meeting link.',
                      'أعد تحميل الصفحة قبل الموعد بـ١٥ دقيقة للتحقق من توفر رابط الاجتماع.',
                    )}
                  </p>
                )
              )}
              <Link
                prefetch={false}
                className="text-link"
                href="/work/calendar"
              >
                <CalendarDays size={17} />
                {t('View calendar', 'عرض التقويم')}
              </Link>
            </>
          )}
          {kind === 'opinions' && tasks.length > 0 && (
            <p>
              {t(
                'These actions update the review stage. Draft text stays outside this workspace.',
                'تُحدّث هذه الإجراءات مرحلة المراجعة. يبقى نص المسودة خارج مساحة العمل.',
              )}
            </p>
          )}
          <Forms
            key={id}
            {...{ lang, kind, id, tasks }}
            formKey={ctx.formKey}
            revising={r.status === 'revision_requested'}
            revision={revision(r)}
          />
        </aside>
      </div>
    </>
  );
}
