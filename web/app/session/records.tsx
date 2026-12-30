import { RecordChanges } from './changes';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import {
  ArrowUpRight,
  Bell,
  FileText,
  Files,
  LifeBuoy,
  Receipt,
  WalletCards,
  Undo2,
  Scale,
} from 'lucide-react';
import { Intro, Reading } from '@/components/public';
import {
  billingSections,
  capability,
  formatMinor,
  recordPath,
  type RecordSection,
  type PersonalRecord,
} from '@/lib/auth/customer-records';
import { recordView } from '@/lib/auth/web-session';
import { language } from '@/lib/locale';
import { translate, type Language } from '@/lib/content';
import { Notice } from './notice';
import styles from './customer.module.css';

const icons = {
  documents: Files,
  notifications: Bell,
  tickets: LifeBuoy,
  invoices: Receipt,
  transactions: WalletCards,
  refunds: Undo2,
  disputes: Scale,
};
function copy(lang: Language) {
  const tr = translate(lang);
  const titles = {
    documents: tr('My documents', 'مستنداتي'),
    billing: tr('Billing', 'الفواتير والمدفوعات'),
    tickets: tr('My support tickets', 'تذاكر الدعم الخاصة بي'),
    notifications: tr('Notifications', 'الإشعارات'),
    invoices: tr('Invoices', 'الفواتير'),
    transactions: tr('Transactions', 'المعاملات'),
    refunds: tr('Refunds', 'المبالغ المستردة'),
    disputes: tr('Disputes', 'الاعتراضات'),
    opinions: tr('Legal opinion', 'رأي قانوني'),
    cases: tr('Litigation case', 'قضية'),
    calls: tr('Call request', 'طلب اتصال'),
    consultations: tr('Consultation', 'استشارة'),
  };
  const words: Record<string, string> = {
    approved: tr('Approved', 'مقبول'),
    expired: tr('Expired', 'منتهي'),
    pending: tr('Pending', 'قيد الانتظار'),
    not_requested: tr('Review not requested', 'لم تُطلب مراجعة'),
    rejected: tr('Rejected', 'مرفوض'),
    verified: tr('Verified', 'تم التحقق'),
    unpaid: tr('Unpaid', 'غير مدفوعة'),
    paid: tr('Paid', 'مدفوع'),
    overdue: tr('Overdue', 'متأخرة'),
    cancelled: tr('Cancelled', 'ملغاة'),
    failed: tr('Failed', 'فشلت'),
    processed: tr('Processed', 'تمت المعالجة'),
    refunded: tr('Refunded', 'مستردة'),
    partially_refunded: tr('Partially refunded', 'مستردة جزئيًا'),
    subscription: tr('Subscription', 'اشتراك'),
    wallet_topup: tr('Wallet top-up', 'شحن المحفظة'),
    service_payment: tr('Service payment', 'سداد خدمة'),
    refund: tr('Refund', 'استرداد'),
    open: tr('Open', 'مفتوحة'),
    in_progress: tr('In progress', 'قيد المعالجة'),
    resolved: tr('Resolved', 'تم الحل'),
    closed: tr('Closed', 'مغلقة'),
    under_review: tr('Under review', 'قيد المراجعة'),
    escalated: tr('Escalated', 'تم التصعيد'),
    technical: tr('Technical', 'تقنية'),
    billing: tr('Billing', 'الفوترة'),
    complaint: tr('Complaint', 'شكوى'),
    general: tr('General', 'عامة'),
  };
  const date = (v: string) =>
    new Intl.DateTimeFormat(lang, {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: 'Africa/Cairo',
    }).format(new Date(v));
  const num = (v: number) => new Intl.NumberFormat(lang).format(v);
  const money = (v: string | null, c: string) =>
    v === null
      ? tr('Amount under review', 'المبلغ قيد المراجعة')
      : formatMinor(v, c, lang);
  const label = (r: PersonalRecord) => {
    switch (r.section) {
      case 'documents':
        return r.name;
      case 'invoices':
      case 'tickets':
        return r.number;
      case 'transactions':
        return words[r.type];
      case 'notifications':
        return r.target
          ? tr('Update', 'تحديث') + ' · ' + titles[r.target.section]
          : tr('Account notice', 'إشعار الحساب');
      case 'refunds':
        return words.refund;
      case 'disputes':
        return tr('Dispute', 'اعتراض');
    }
  };
  const state = (r: PersonalRecord) =>
    r.section === 'documents'
      ? words[r.review]
      : r.section === 'notifications'
        ? r.read
          ? tr('Read', 'مقروء')
          : tr('Unread', 'غير مقروء')
        : words[r.status];
  const totals = {
    invoices: tr('Outstanding invoices', 'الفواتير المستحقة'),
    transactions: tr(
      'Gross charges before refunds',
      'إجمالي المدفوعات قبل الاسترداد',
    ),
    refunds: tr('Confirmed refunds', 'المبالغ المستردة المؤكدة'),
  };
  return { tr, titles, words, date, num, money, label, state, totals };
}

export async function RecordLinks({
  access,
  lang,
}: {
  access: Partial<Record<'documents' | 'notifications' | 'billing', boolean>>;
  lang: Language;
}) {
  const { titles, tr, num } = copy(lang);
  const view = access.notifications ? await recordView('notifications') : null;
  const unread = view?.ok && 'unread' in view.data ? view.data.unread : null;
  return (
    <nav
      className={styles.links}
      aria-label={tr('Records and updates', 'السجلات والتحديثات')}
    >
      {access.documents && (
        <Link prefetch={false} href="/session/documents">
          <Files />
          {titles.documents}
          <ArrowUpRight />
        </Link>
      )}
      {access.billing && (
        <Link prefetch={false} href="/session/billing">
          <WalletCards />
          {titles.billing}
          <ArrowUpRight />
        </Link>
      )}
      {access.notifications && (
        <Link prefetch={false} href="/session/notifications">
          <Bell />
          {titles.notifications}
          {unread !== null && (
            <small>
              {num(unread)} {tr('unread', 'غير مقروء')}
            </small>
          )}
          <ArrowUpRight />
        </Link>
      )}
    </nav>
  );
}
export async function BillingPage() {
  const lang = await language();
  const { tr, titles, money, totals } = copy(lang);
  const views = await Promise.all(
    billingSections.map((section) => recordView(section)),
  );
  const error = views.find((v) => !v.ok);
  return (
    <>
      <Intro
        icon={WalletCards}
        title={titles.billing}
        text={tr(
          'Amounts are grouped by currency. Gross charges exclude wallet top-ups.',
          'تُعرض المبالغ حسب العملة. لا يشمل إجمالي المدفوعات شحن المحفظة.',
        )}
      />
      <Reading>
        {error && !error.ok ? (
          <Notice lang={lang} error={error.error} />
        ) : (
          <nav className={styles.links}>
            {billingSections.map((section, i) => {
              const v = views[i];
              const Icon = icons[section];
              return (
                <Link key={section} href={recordPath(section)} prefetch={false}>
                  <Icon />
                  <span>
                    {titles[section]}
                    {section !== 'disputes' &&
                      v.ok &&
                      'items' in v.data &&
                      v.data.totals.map((t) => (
                        <small key={t.currency} className={styles.hint}>
                          {totals[section]} ·{' '}
                          <bdi>{money(t.amountMinor, t.currency)}</bdi>
                        </small>
                      ))}
                  </span>
                  <ArrowUpRight />
                </Link>
              );
            })}
          </nav>
        )}
        <Back lang={lang} />
      </Reading>
    </>
  );
}
function Back({ lang }: { lang: Language }) {
  return (
    <Link href="/session/dashboard" className="text-link" prefetch={false}>
      {translate(lang)('My dashboard', 'لوحة حسابي')}
    </Link>
  );
}

function Details({ item: r, lang }: { item: PersonalRecord; lang: Language }) {
  const { tr, titles, date, num, words, label, state, money } = copy(lang);
  const row = (name: string, value: string) => (
    <div>
      <dt>{name}</dt>
      <dd>
        <bdi>{value}</bdi>
      </dd>
    </div>
  );
  const target = 'target' in r ? r.target : null;
  const destination = target
    ? (target.section === 'invoices'
        ? recordPath('invoices')
        : '/session/' + target.section) +
      '/' +
      target.id
    : null;
  return (
    <section className={styles.summary}>
      <h2>
        <bdi>{label(r)}</bdi>
      </h2>
      <dl className={styles.details}>
        {row(tr('Status', 'الحالة'), state(r))}
        {row(tr('Created', 'تاريخ الإنشاء'), date(r.created))}
        {'amountMinor' in r &&
          row(tr('Amount', 'المبلغ'), money(r.amountMinor, r.currency))}
        {r.section === 'invoices' && row(tr('Due', 'الاستحقاق'), date(r.due))}
        {r.section === 'refunds' && (
          <>
            {row(
              tr('Original payment', 'الدفعة الأصلية'),
              money(r.originalMinor, r.currency),
            )}
            {r.processed &&
              row(tr('Processed', 'تاريخ المعالجة'), date(r.processed))}
          </>
        )}
        {'resolved' in r &&
          r.resolved &&
          row(tr('Resolved', 'تاريخ الحل'), date(r.resolved))}
        {r.section === 'documents' && (
          <>
            {row(tr('File type', 'نوع الملف'), r.mime)}
            {row(tr('Size in bytes', 'الحجم بالبايت'), num(r.size))}
            {r.category && row(tr('Category', 'التصنيف'), r.category)}
            {row(
              tr('Availability', 'الإتاحة'),
              tr('Information only', 'معلومات فقط'),
            )}
          </>
        )}
        {r.section === 'tickets' && 'subject' in r && (
          <>
            {row(tr('Category', 'التصنيف'), words[r.category])}
            {row(tr('Last updated', 'آخر تحديث'), date(r.updated))}
            {row(tr('Subject', 'الموضوع'), r.subject)}
            {row(tr('Your request', 'طلبك'), r.description)}
          </>
        )}
      </dl>
      {r.section === 'notifications' && (
        <p>
          {r.content ? (
            <bdi>{tr(r.content.en, r.content.ar)}</bdi>
          ) : destination ? (
            tr(
              'Open the related record to review the latest information.',
              'افتح السجل المرتبط للاطلاع على آخر المعلومات.',
            )
          ) : (
            tr(
              'This notice has no available record. Contact the firm for help.',
              'لا يتوفر سجل مرتبط بهذا الإشعار. تواصل مع المكتب للمساعدة.',
            )
          )}
        </p>
      )}
      {target && destination && (
        <Link href={destination} prefetch={false} className="text-link">
          {tr('Related record', 'السجل المرتبط')} · {titles[target.section]}
        </Link>
      )}
      {r.section === 'tickets' &&
        'attachments' in r &&
        r.attachments.length > 0 && (
          <>
            <h3>{tr('Recent attachments', 'المرفقات الأخيرة')}</h3>
            <nav className={styles.links}>
              {r.attachments.map((f) => (
                <Link
                  key={f.id}
                  href={'/session/documents/' + f.id}
                  prefetch={false}
                >
                  <FileText />
                  <span>
                    <bdi>{f.name}</bdi>
                  </span>
                  <ArrowUpRight />
                </Link>
              ))}
            </nav>
          </>
        )}
    </section>
  );
}

export async function RecordsPage({
  section,
  id,
  page = '1',
}: {
  section: RecordSection;
  id?: string;
  page?: string | string[];
}) {
  if (typeof page !== 'string' || !/^[1-9]\d{0,3}$/.test(page)) notFound();
  const lang = await language();
  const { tr, titles, num, date, state, label, money, totals } = copy(lang);
  const view = await recordView(section, Number(page), id);
  const base = recordPath(section);
  const data = view.ok ? view.data : null;
  return (
    <>
      <Intro
        icon={icons[section]}
        title={titles[section]}
        text={
          process.env.TARGET_CUSTOMER_MUTATIONS === 'local' &&
          (section === 'notifications' || section === 'tickets')
            ? tr('Times are shown in Cairo time.', 'الأوقات بتوقيت القاهرة.')
            : tr(
                'Read-only records. Times are shown in Cairo time.',
                'سجلات للعرض فقط. الأوقات بتوقيت القاهرة.',
              )
        }
      />
      <Reading>
        {!view.ok && <Notice lang={lang} error={view.error} />}
        {data && 'items' in data && (
          <>
            {data.unread !== null && (
              <h2>
                {tr('Unread', 'غير مقروء')} · {num(data.unread)}
              </h2>
            )}
            {(section === 'invoices' ||
              section === 'transactions' ||
              section === 'refunds') &&
              data.totals.map((t) => (
                <p key={t.currency}>
                  {totals[section]} ·{' '}
                  <bdi>{money(t.amountMinor, t.currency)}</bdi>
                </p>
              ))}
            {!data.items.length && (
              <p>
                {tr('No records on this page.', 'لا توجد سجلات في هذه الصفحة.')}
              </p>
            )}
            <nav className={styles.links}>
              {data.items.map((item) => (
                <Link
                  prefetch={false}
                  href={base + '/' + item.id}
                  key={item.id}
                >
                  <span>
                    <bdi>{label(item)}</bdi> · {state(item)}
                    <small className={styles.hint}>
                      {date(item.created)}
                      {'amountMinor' in item && (
                        <>
                          {' '}
                          · <bdi>{money(item.amountMinor, item.currency)}</bdi>
                        </>
                      )}
                    </small>
                  </span>
                  <ArrowUpRight />
                </Link>
              ))}
              {data.page > 1 && (
                <Link prefetch={false} href={base + '?page=' + (data.page - 1)}>
                  {tr('Previous', 'السابق')}
                </Link>
              )}
              {data.hasMore && (
                <Link prefetch={false} href={base + '?page=' + (data.page + 1)}>
                  {tr('Next', 'التالي')}
                </Link>
              )}
            </nav>
          </>
        )}
        {data && !('items' in data) && <Details item={data} lang={lang} />}
        {data && (
          <RecordChanges
            section={section}
            item={'items' in data ? undefined : data}
            lang={lang}
          />
        )}
        <nav className={styles.links}>
          {id && (
            <Link href={base} prefetch={false}>
              {titles[section]}
            </Link>
          )}
          {capability(section) === 'billing' && (
            <Link href="/session/billing" prefetch={false}>
              {titles.billing}
            </Link>
          )}
        </nav>
        <Back lang={lang} />
      </Reading>
    </>
  );
}
