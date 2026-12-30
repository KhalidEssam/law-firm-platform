import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { Reading, Intro } from '@/components/public';
import { ClipboardCheck } from 'lucide-react';
import { language } from '@/lib/locale';
import { translate } from '@/lib/content';
import { isolatedContext } from '@/lib/auth/web-session';
import { status } from '@/lib/auth/changes';
import { destination, type LegalAction } from '@/lib/auth/legal';
import { Change } from '../../changes';

export default async function Recovery({
  params,
  searchParams,
}: {
  params: Promise<{ key: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  const { key } = await params,
    ctx = await isolatedContext(),
    lang = await language(),
    tr = translate(lang);
  if (!ctx?.settings.mutations || !/^[a-f0-9-]{36}$/.test(key)) notFound();
  if (!ctx.token) redirect('/session');
  const result = await status({ cfg: ctx.settings, token: ctx.token }, key);
  const error = Number((await searchParams).error);
  if (result === 401) redirect('/session/expired');
  const receipt = typeof result === 'number' ? null : result;
  const ticket =
    receipt && ['edit', 'create', 'reopen'].includes(receipt.action);
  const next =
    receipt && Object.hasOwn(destination, receipt.action)
      ? receipt.id
        ? '/session/' +
          destination[receipt.action as LegalAction] +
          '/' +
          receipt.id
        : '/session/services'
      : ticket
        ? '/session/tickets' + (receipt.id ? '/' + receipt.id : '')
        : receipt && ['name', 'profile'].includes(receipt.action)
          ? '/session/profile'
          : '/session/notifications';
  const done = receipt?.state === 'done';
  const confirm =
    receipt?.state === 'approved' &&
    receipt.draft &&
    ['name', 'reopen', 'submit', 'litigation'].includes(receipt.action) &&
    !error;
  const message =
    error === 409
      ? tr(
          'The record changed or your allowance is exhausted. Check your balance and reload before retrying.',
          'تغيّر السجل أو نفدت الحصة. راجع رصيدك وأعد تحميل الصفحة.',
        )
      : error === 400
        ? tr(
            'Check the fields or reload the form to renew your session protection.',
            'راجع الحقول أو أعد تحميل النموذج لتجديد الحماية.',
          )
        : error === 429
          ? tr(
              'Too many attempts. Wait a minute and check again.',
              'محاولات كثيرة. انتظر دقيقة وتحقق مجددًا.',
            )
          : result === 403 || error === 403
            ? tr(
                'Access denied. Review your permissions or sign in again.',
                'تم رفض الوصول. تحقق من صلاحياتك أو سجل الدخول مجددًا.',
              )
            : done
              ? tr('Your change was saved.', 'تم حفظ التغيير.')
              : confirm
                ? tr(
                    'Identity verified. Review the change before confirming.',
                    'تم التحقق من هويتك. راجع التغيير قبل التأكيد.',
                  )
                : receipt?.state === 'cancelled'
                  ? tr(
                      'The request expired or was cancelled. Nothing changed.',
                      'انتهت صلاحية الطلب أو تم إلغاؤه. لم تتغير البيانات.',
                    )
                  : receipt
                    ? tr(
                        'Verification is incomplete. Cancel and start again.',
                        'التحقق غير مكتمل. ألغ الطلب وابدأ مجددًا.',
                      )
                    : tr(
                        'No confirmed result is available. Check again before submitting another request.',
                        'لا توجد نتيجة مؤكدة. تحقق من الحالة قبل إرسال طلب جديد.',
                      );
  return (
    <>
      <Intro
        icon={ClipboardCheck}
        title={tr('Request status', 'حالة الطلب')}
        text={message}
      />
      <Reading>
        {confirm && receipt?.draft && (
          <Change
            lang={lang}
            op={receipt.action}
            target={receipt.id ?? ''}
            rev={receipt.draft.version}
            receipt={key}
            stage="confirm"
            label={tr('Confirm change', 'تأكيد التغيير')}
          >
            {receipt.action === 'litigation' ? (
              <>
                <p>
                  {tr(
                    'Open a case using one request?',
                    'فتح قضية باستخدام طلب واحد؟',
                  )}
                </p>
                {Object.entries(receipt.draft).map(([name, value]) => (
                  <p key={name}>
                    <bdi>{value}</bdi>
                    <input type="hidden" name={name} value={value} />
                  </p>
                ))}
              </>
            ) : receipt.action === 'submit' ? (
              <p>
                {tr(
                  'Submit this draft and use one request?',
                  'تقديم هذه المسودة واستهلاك طلب واحد؟',
                )}{' '}
                <Link prefetch={false} href={next}>
                  {tr('Review draft', 'راجع المسودة')}
                </Link>{' '}
                · {receipt.draft.version}
              </p>
            ) : receipt.action === 'name' ? (
              <p>
                {tr('New full name', 'الاسم الكامل الجديد')}{' '}
                <bdi>{receipt.draft.fullName}</bdi>
                <input
                  type="hidden"
                  name="fullName"
                  value={receipt.draft.fullName}
                />
              </p>
            ) : (
              <p>
                {tr('Reopen this ticket?', 'إعادة فتح التذكرة؟')}{' '}
                <Link prefetch={false} href={next}>
                  {tr('Review ticket', 'مراجعة التذكرة')}
                </Link>
              </p>
            )}
          </Change>
        )}
        {receipt && !done && receipt.state !== 'cancelled' && (
          <Change
            lang={lang}
            op="cancel"
            receipt={key}
            label={tr('Cancel request', 'إلغاء الطلب')}
          />
        )}
        {!done && (
          <p>
            <Link
              className="text-link"
              prefetch={false}
              href={'/session/recovery/' + key}
            >
              {tr('Check again', 'تحقق مجددًا')}
            </Link>
          </p>
        )}
        {receipt && (
          <p>
            <Link className="text-link" prefetch={false} href={next}>
              {tr('View record', 'عرض السجل')}
            </Link>
          </p>
        )}
        <p>
          <Link
            className="text-link"
            prefetch={false}
            href="/session/dashboard"
          >
            {tr('My dashboard', 'لوحة حسابي')}
          </Link>
        </p>
      </Reading>
    </>
  );
}
