import Link from 'next/link';
import { ArrowDown, Clock3, ArrowRight, ChevronDown } from 'lucide-react';
import { translate, type Language } from '@/lib/content';
import { options, reference, meeting, type Matter } from '@/lib/portal/records';
import type { Kind } from '@/lib/portal/access';
import { labels } from '@/lib/portal/fields';
import { RequestForm } from './form';
import type { portalApi } from '@/lib/portal/api';
import { Status, service, when, word } from './queues';

function Timeline({ r, lang }: { r: Matter; lang: Language }) {
  const tr = translate(lang);
  const dates = [
    [r.createdAt, tr('Created', 'تم الإنشاء')],
    [r.submittedAt, tr('Submitted', 'تم الإرسال')],
    [r.assignedAt, tr('Assigned', 'تم الإسناد')],
    [r.respondedAt, tr('Response recorded', 'تم تسجيل الرد')],
    [r.quoteIssuedAt, tr('Quote issued', 'صدر عرض السعر')],
    [r.quoteAcceptedAt, tr('Quote accepted', 'تم قبول عرض السعر')],
    [r.callStartedAt, tr('Call started', 'بدأت المكالمة')],
    [r.callEndedAt, tr('Call ended', 'انتهت المكالمة')],
    [r.completedAt, tr('Completed', 'اكتمل الطلب')],
    [r.actualDeliveryDate, tr('Delivered', 'تم التسليم')],
    [r.closedAt, tr('Closed', 'أُغلقت القضية')],
    [r.updatedAt, tr('Last updated', 'آخر تحديث')],
  ]
    .filter((d): d is [string, string] => !!d[0])
    .sort((a, b) => Date.parse(a[0]) - Date.parse(b[0]));
  return (
    <section className="portal-box">
      <h2>{tr('Timeline', 'التسلسل الزمني')}</h2>
      <p>
        {tr(
          'Milestones recorded on this request.',
          'المراحل المسجلة لهذا الطلب.',
        )}
      </p>
      <ol className="events">
        {dates.map(([date, label]) => (
          <li key={label}>
            <strong>{label}</strong>
            <time dateTime={date}>{when(lang, date)}</time>
          </li>
        ))}
      </ol>
    </section>
  );
}
export function facts(
  lang: Language,
  r: Matter,
  kind: Kind,
  professional = false,
) {
  const tr = translate(lang);
  const fmt = (s?: string | null) => (s ? word(lang, s) : undefined);
  const at = (s?: string | null) => (s ? when(lang, s) : undefined);
  const calendar = (s?: string | null) =>
    s && Number.isFinite(Date.parse(s))
      ? new Intl.DateTimeFormat(lang, {
          dateStyle: 'medium',
          timeZone: 'UTC',
        }).format(new Date(s))
      : undefined;
  const amount = (v: Matter['quoteAmount']) =>
    v
      ? new Intl.NumberFormat(lang, {
          style: 'currency',
          currency: v.currency,
          currencyDisplay: 'code',
        }).format(Number(v.amount))
      : undefined;
  const d = r.caseDetails,
    q = r.quoteDetails;
  const minutes = (v?: number | null) =>
    v != null ? v + ' ' + tr('min', 'دقيقة') : undefined;
  const rows: [string, unknown][] = [
    [tr('Reference', 'رقم الطلب'), reference(r)],
    [tr('Created', 'تاريخ الإنشاء'), at(r.createdAt)],
    [
      tr('Professional', 'المختص'),
      r.assignedProviderId || r.assignedLawyerId
        ? tr('Assigned', 'تم الإسناد')
        : tr('Unassigned', 'لم يُسند بعد'),
    ],
    [
      tr('Type', 'النوع'),
      fmt(r.consultationType || r.opinionType || r.caseType),
    ],
    [tr('Category', 'التصنيف'), r.category || r.caseSubtype],
    [tr('Urgency', 'درجة الاستعجال'), fmt(r.urgency || r.priority)],
    [tr('Response deadline', 'الموعد النهائي للرد'), at(r.slaDeadline)],
    [tr('Description', 'الوصف'), r.description],
    [tr('Purpose', 'الغرض'), professional ? r.purpose : undefined],
    [
      tr('Requested delivery', 'موعد التسليم المطلوب'),
      professional ? at(r.requestedDeliveryDate) : undefined,
    ],
    [
      tr('Jurisdiction', 'الاختصاص القضائي'),
      [r.jurisdiction?.country, r.jurisdiction?.region, r.jurisdiction?.city]
        .filter(Boolean)
        .join(' · '),
    ],
    [tr('Legal question', 'السؤال القانوني'), r.legalQuestion],
    [tr('Background', 'الخلفية'), r.backgroundContext],
    [tr('Relevant facts', 'الوقائع ذات الصلة'), r.relevantFacts],
    [tr('Specific issues', 'المسائل المحددة'), r.specificIssues],
    [tr('Delivery format', 'صيغة التسليم'), fmt(r.deliveryFormat)],
    [
      tr('Expected completion', 'الإنجاز المتوقع'),
      at(r.expectedCompletionDate),
    ],
    [tr('Delivered', 'تم التسليم'), at(r.actualDeliveryDate)],
    [tr('Draft version', 'إصدار المسودة'), r.draftVersion],
    [
      tr('Final version', 'الإصدار النهائي'),
      r.status === 'completed' ? r.finalVersion : null,
    ],
    [tr('Estimated cost', 'التكلفة التقديرية'), amount(r.estimatedCost)],
    [tr('Final cost', 'التكلفة النهائية'), amount(r.finalCost)],
    [
      tr('Payment', 'الدفع'),
      fmt(r.paymentStatus) ??
        (typeof r.isPaid === 'boolean'
          ? fmt(r.isPaid ? 'paid' : 'unpaid')
          : undefined),
    ],
    [tr('Court', 'المحكمة'), r.courtName || d?.courtName],
    [tr('Location', 'الموقع'), d?.courtLocation],
    [tr('Court file', 'رقم ملف المحكمة'), d?.courtFileNumber],
    [
      tr('Plaintiff', 'المدعي'),
      d?.plaintiff && d.plaintiff.name + ' · ' + fmt(d.plaintiff.type),
    ],
    [
      tr('Defendant', 'المدعى عليه'),
      d?.defendant && d.defendant.name + ' · ' + fmt(d.defendant.type),
    ],
    [tr('Filing date', 'تاريخ القيد'), calendar(d?.filingDate)],
    [
      tr('Hearings', 'الجلسات'),
      d?.hearingDates
        ?.map((s) =>
          s.includes('T') && Number.isFinite(Date.parse(s))
            ? at(s)
            : calendar(s),
        )
        .join(' · '),
    ],
    [
      tr('Claim', 'المطالبة'),
      d?.claimAmount != null
        ? d.claimAmount + ' ' + (d.claimCurrency ?? '')
        : null,
    ],
    [tr('Accepted version', 'الإصدار المقبول'), r.acceptedQuoteVersion],
    [tr('Preferred date', 'التاريخ المفضل'), calendar(r.preferredDate)],
    [tr('Preferred time', 'الوقت المفضل'), r.preferredTime],
    [tr('Scheduled for', 'الموعد'), at(r.scheduledAt)],
    [tr('Scheduled duration', 'المدة المقررة'), minutes(r.scheduledDuration)],
    [tr('Platform', 'المنصة'), fmt(r.callPlatform)],
    [tr('Call started', 'بدأت المكالمة'), at(r.callStartedAt)],
    [tr('Call ended', 'انتهت المكالمة'), at(r.callEndedAt)],
    [tr('Actual duration', 'المدة الفعلية'), minutes(r.actualDuration)],
  ];
  const quote: [string, unknown][] = [
    [tr('Version', 'الإصدار'), r.quoteVersion],
    [tr('Amount', 'المبلغ'), amount(r.quoteAmount)],
    [tr('Issued', 'تاريخ الإصدار'), at(r.quoteIssuedAt)],
    [tr('Valid until', 'صالح حتى'), at(r.quoteValidUntil)],
    [tr('Base amount', 'المبلغ الأساسي'), q?.baseAmount],
    [tr('Court fees', 'رسوم المحكمة'), q?.courtFees],
    [tr('Expert fees', 'أتعاب الخبراء'), q?.expertFees],
    [tr('Administration', 'الرسوم الإدارية'), q?.administrativeFees],
    [
      tr('Contingency fee', 'أتعاب مشروطة'),
      q?.contingencyFee
        ? q.contingencyPercentage != null
          ? q.contingencyPercentage + '%'
          : tr('Yes', 'نعم')
        : undefined,
    ],
    [tr('Notes', 'ملاحظات'), q?.notes],
  ];
  for (const line of q?.breakdown ?? [])
    quote.push([
      line.item,
      [line.amount, line.description].filter((v) => v != null).join(' · '),
    ]);
  function grid(entries: [string, unknown][]) {
    return (
      <dl className="facts">
        {entries.map(([name, value], i) =>
          value != null && value !== '' ? (
            <div key={i}>
              <dt>{name}</dt>
              <dd>
                <bdi>{String(value)}</bdi>
              </dd>
            </div>
          ) : null,
        )}
      </dl>
    );
  }
  return (
    <>
      {r.quoteAmount && (
        <section className="portal-box quote">
          <h2>{tr('Latest quote', 'أحدث عرض سعر')}</h2>
          {grid(quote)}
          {r.status === 'quote_sent' &&
            r.quoteValidUntil &&
            Date.parse(r.quoteValidUntil) <= Date.now() && (
              <p>{tr('This quote has expired.', 'انتهت صلاحية هذا العرض.')}</p>
            )}
        </section>
      )}
      <section className="portal-box">
        <h2>{tr('Request details', 'تفاصيل الطلب')}</h2>
        {grid(rows)}
        {!professional && kind === 'opinions' && r.status === 'completed' && (
          <p>
            {tr(
              'Contact the firm for the delivered opinion.',
              'تواصل مع المكتب للحصول على الرأي القانوني النهائي.',
            )}
          </p>
        )}
      </section>
    </>
  );
}
export function Detail({
  kind,
  r,
  lang,
  grants,
  formKey,
  timeline,
  joinFailed,
  attachments,
}: {
  kind: Kind;
  r: Matter;
  lang: Language;
  grants: string[];
  formKey: string;
  timeline: boolean;
  joinFailed: boolean;
  attachments: Awaited<
    ReturnType<ReturnType<typeof portalApi>['attachments']>
  > | null;
}) {
  const tr = translate(lang),
    path = '/portal/' + kind + '/' + r.id;
  const ops = options(kind, r, grants);
  const initial = {
    subject: r.subject ?? '',
    title: r.title ?? '',
    description: r.description ?? '',
    courtName: r.courtName ?? '',
    opinionType: r.opinionType ?? '',
    legalQuestion: r.legalQuestion ?? '',
    backgroundContext: r.backgroundContext ?? '',
    relevantFacts: r.relevantFacts ?? '',
    deliveryFormat: r.deliveryFormat ?? '',
    country: r.jurisdiction?.country ?? '',
  };
  const canJoin = kind === 'calls' && meeting(r);
  const guidance =
    r.status === 'draft'
      ? tr('Review your draft before submission.', 'راجع المسودة قبل إرسالها.')
      : r.status === 'quote_sent'
        ? tr(
            'Review the latest amount, terms and expiry date.',
            'راجع المبلغ والشروط وموعد انتهاء العرض.',
          )
        : r.status === 'awaiting_info'
          ? tr(
              'Review the information needed for your consultation.',
              'راجع المعلومات المطلوبة لاستشارتك.',
            )
          : r.status === 'quote_accepted' && r.paymentStatus === 'pending'
            ? tr(
                'Contact the firm about payment.',
                'تواصل مع المكتب بشأن الدفع.',
              )
            : ['completed', 'closed', 'cancelled', 'rejected'].includes(
                  r.status,
                )
              ? tr('Review the recorded milestones.', 'راجع المراحل المسجلة.')
              : tr(
                  'Check the timeline for updates.',
                  'راجع التسلسل الزمني للاطلاع على المستجدات.',
                );
  return (
    <>
      <div className="portal-line">
        <h2>
          <bdi>
            {r.subject || r.title || r.purpose || service(kind)[lang].title}
          </bdi>
        </h2>
        <Status lang={lang} r={r} />
      </div>
      {timeline ? (
        <>
          <Link prefetch={false} className="text-link" href={path}>
            {tr('Back to details', 'العودة إلى التفاصيل')}
            <ArrowRight size={18} />
          </Link>
          <Timeline lang={lang} r={r} />
        </>
      ) : (
        <>
          <a href="#next-steps" className="text-link steps-jump">
            {tr('Go to next steps', 'الانتقال إلى الخطوات التالية')}
            <ArrowDown size={16} />
          </a>
          <div className="matter-grid">
            <div>
              {facts(lang, r, kind)}
              {attachments && (
                <section className="portal-box files">
                  <h2>{tr('Attachments', 'المرفقات')}</h2>
                  {!attachments.ok ? (
                    <p>
                      {tr(
                        'Attachment details unavailable.',
                        'تفاصيل المرفقات غير متاحة.',
                      )}
                    </p>
                  ) : attachments.data.length ? (
                    attachments.data.map((file, i) => (
                      <p key={i}>
                        <strong>
                          <bdi>{file.fileName}</bdi>
                        </strong>
                        <br />
                        {when(lang, file.uploadedAt)} ·{' '}
                        {file.isVerified
                          ? tr('Verified', 'تم التحقق')
                          : tr('Unverified', 'لم يتم التحقق')}
                      </p>
                    ))
                  ) : (
                    <p>
                      {tr('No visible attachments.', 'لا توجد مرفقات ظاهرة.')}
                    </p>
                  )}
                </section>
              )}
            </div>
            <aside
              className="portal-box next-steps"
              id="next-steps"
              tabIndex={-1}
            >
              <h2>{tr('Next steps', 'الخطوات التالية')}</h2>
              <p>{guidance}</p>
              <Link
                className="text-link"
                prefetch={false}
                href={path + '/timeline'}
              >
                <Clock3 size={17} />
                {tr('View timeline', 'عرض التسلسل الزمني')}
              </Link>
              {joinFailed && (
                <p role="alert">
                  {tr('Meeting unavailable.', 'الاجتماع غير متاح.')}
                </p>
              )}
              {canJoin ? (
                <a
                  className="action"
                  referrerPolicy="no-referrer"
                  href={path + '/join'}
                >
                  {tr('Join meeting', 'الانضمام إلى الاجتماع')}
                </a>
              ) : (
                kind === 'calls' &&
                r.scheduledAt &&
                ['scheduled', 'rescheduled', 'in_progress'].includes(
                  r.status,
                ) && (
                  <p>
                    {tr(
                      'Reload near the appointment to check meeting access.',
                      'أعد تحميل الصفحة قرب الموعد للتحقق من إمكانية الانضمام.',
                    )}
                  </p>
                )
              )}
              {ops.map((op) => (
                <details key={op + '-' + r.id + '-' + r.status}>
                  <summary>
                    {op === 'edit'
                      ? tr('Edit details', 'تعديل التفاصيل')
                      : tr(...labels[op])}
                    <ChevronDown size={18} />
                  </summary>
                  <RequestForm
                    {...{
                      lang,
                      kind,
                      op,
                      formKey,
                      id: r.id,
                      version: r.updatedAt ?? r.createdAt,
                    }}
                    initial={
                      op === 'edit'
                        ? initial
                        : op === 'reschedule'
                          ? {
                              durationMinutes: String(
                                r.scheduledDuration ?? 30,
                              ),
                            }
                          : undefined
                    }
                    quoteVersion={
                      op === 'accept'
                        ? (r.quoteVersion ?? undefined)
                        : undefined
                    }
                  />
                </details>
              ))}
              <Link className="text-link" href="/contact">
                {tr('Contact the firm', 'اتصل بالمكتب')}
              </Link>
            </aside>
          </div>
        </>
      )}
    </>
  );
}
