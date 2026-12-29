import Link from 'next/link';
import {
  Bell,
  BookOpen,
  Files,
  CreditCard,
  Headphones,
  ReceiptText,
  ChartColumn,
  Settings,
  ArrowLeftRight,
  Undo2,
  Scale,
  FileText,
  ChevronRight,
  ChevronDown,
  Menu,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { type Language, translate } from '@/lib/content';
import { accessible, type Section, type Rights } from '@/lib/records/contracts';
import type { Records } from '@/lib/records/context';
import { when, word } from '../portal/queues';
export type Props = Records & {
  lang: Language;
  area: Section;
  id?: string;
  page: number;
  filter: string;
};
export const menu = {
  membership: [BookOpen, 'Membership', 'العضوية'],
  usage: [ChartColumn, 'Usage', 'الاستخدام'],
  documents: [Files, 'Documents', 'المستندات'],
  billing: [ReceiptText, 'Billing', 'الفواتير'],
  invoices: [FileText, 'Invoice', 'الفاتورة'],
  transactions: [ArrowLeftRight, 'Transactions', 'المعاملات'],
  'payment-methods': [CreditCard, 'Payment methods', 'وسائل الدفع'],
  refunds: [Undo2, 'Refunds', 'المبالغ المستردة'],
  disputes: [Scale, 'Disputes', 'النزاعات'],
  support: [Headphones, 'Support', 'الدعم'],
  notifications: [Bell, 'Notifications', 'الإشعارات'],
  preferences: [Settings, 'Preferences', 'التفضيلات'],
} as const;
export function name(lang: Language, area: Section) {
  return menu[area][lang === 'ar' ? 2 : 1];
}
export const url = (area: Section) =>
  area === 'preferences' ? '/account/preferences' : '/portal/' + area;
export function Navigation({
  lang,
  rights,
  docs,
  area,
}: {
  lang: Language;
  rights: Rights;
  docs: boolean;
  area?: Section;
}) {
  const links: Section[] = area
    ? [
        'membership',
        'usage',
        'documents',
        'billing',
        'transactions',
        'payment-methods',
        'refunds',
        'disputes',
        'support',
        'notifications',
        'preferences',
      ]
    : [
        'membership',
        'documents',
        'billing',
        'payment-methods',
        'support',
        'notifications',
      ];
  const nav = (
    <div
      className={area ? 'record-nav' : 'record-shortcuts'}
      role="navigation"
      aria-label={translate(lang)('Personal records', 'السجلات الشخصية')}
    >
      {links
        .filter((k) => accessible(k, rights, docs))
        .map((k) => {
          const Icon = menu[k][0];
          return (
            <Link
              key={k}
              prefetch={false}
              href={url(k)}
              aria-current={
                area === k || (area === 'invoices' && k === 'billing')
                  ? 'page'
                  : undefined
              }
            >
              <Icon size={18} />
              {name(lang, k)}
            </Link>
          );
        })}
    </div>
  );
  if (!area) return nav;
  return (
    <>
      <div className="record-wide">{nav}</div>
      <details key={area} className="record-mobile">
        <summary>
          <Menu size={19} />
          {translate(lang)('All account sections', 'جميع أقسام الحساب')}
          <ChevronDown size={18} />
        </summary>
        {nav}
      </details>
    </>
  );
}
const terms: Record<string, [string, string]> = {
  open: ['Open', 'مفتوح'],
  closed: ['Closed', 'مغلق'],
  resolved: ['Resolved', 'تم الحل'],
  escalated: ['Escalated', 'تم التصعيد'],
  technical: ['Technical', 'تقني'],
  billing: ['Billing', 'الفواتير'],
  general: ['General', 'عام'],
  complaint: ['Complaint', 'شكوى'],
  overdue: ['Overdue', 'متأخر'],
  partially_refunded: ['Partially refunded', 'استرداد جزئي'],
  approved: ['Approved', 'تمت الموافقة'],
  processed: ['Processed', 'تمت المعالجة'],
  subscription: ['Subscription', 'اشتراك'],
  wallet_topup: ['Wallet top-up', 'شحن المحفظة'],
  service_payment: ['Service payment', 'دفع خدمة'],
  refund: ['Refund', 'استرداد'],
  credit_card: ['Credit card', 'بطاقة ائتمان'],
  debit_card: ['Debit card', 'بطاقة خصم'],
  wallet: ['Wallet', 'محفظة'],
  bank_transfer: ['Bank transfer', 'تحويل مصرفي'],
  apple_pay: ['Apple Pay', 'Apple Pay'],
  google_pay: ['Google Pay', 'Google Pay'],
  mada: ['Mada', 'مدى'],
  in_app: ['In app', 'داخل التطبيق'],
  email: ['Email', 'البريد الإلكتروني'],
  sms: ['Text messages', 'رسائل نصية'],
  push: ['Push notifications', 'إشعارات فورية'],
  whatsapp: ['WhatsApp', 'واتساب'],
  consultations: ['Consultations', 'الاستشارات'],
  consultation: ['Consultation', 'استشارة'],
  legal_opinion: ['Legal opinion', 'رأي قانوني'],
  litigation_case: ['Litigation case', 'قضية'],
  call_request: ['Call request', 'طلب مكالمة'],
  opinions: ['Legal opinions', 'الآراء القانونية'],
  services: ['Services', 'الخدمات'],
  cases: ['Litigation', 'التقاضي'],
  callMinutes: ['Call minutes', 'دقائق المكالمات'],
  CONSULTATION_ASSIGNED: ['Consultation assigned', 'إسناد الاستشارة'],
  CONSULTATION_COMPLETED: ['Consultation completed', 'اكتمال الاستشارة'],
  CONSULTATION_UPDATED: ['Consultation updated', 'تحديث الاستشارة'],
  OPINION_ASSIGNED: ['Opinion assigned', 'إسناد الرأي القانوني'],
  OPINION_COMPLETED: ['Opinion completed', 'اكتمال الرأي القانوني'],
  OPINION_STATUS_CHANGED: [
    'Opinion status changed',
    'تغيّر حالة الرأي القانوني',
  ],
  INVOICE_GENERATED: ['Invoice issued', 'إصدار فاتورة'],
  PAYMENT_RECEIVED: ['Payment received', 'استلام دفعة'],
  PAYMENT_FAILED: ['Payment failed', 'تعذّر الدفع'],
  SUBSCRIPTION_DUE: ['Subscription due', 'استحقاق الاشتراك'],
  TICKET_REPLY: ['Ticket reply', 'رد على تذكرة'],
  REQUEST_MESSAGE: ['Request message', 'رسالة طلب'],
  SYSTEM_ANNOUNCEMENT: ['System announcement', 'إعلان النظام'],
};
export function term(lang: Language, key: string) {
  return Object.hasOwn(terms, key)
    ? translate(lang)(...terms[key])
    : word(lang, key);
}
export function Item({
  title,
  detail,
  tag,
  href,
  children,
}: {
  title: ReactNode;
  detail?: ReactNode;
  tag?: ReactNode;
  href?: string;
  children?: ReactNode;
}) {
  const row = (
    <>
      <div className="record-copy">
        <strong>{title}</strong>
        {detail && <small>{detail}</small>}
      </div>
      {tag && <span className="state-tag">{tag}</span>}
      {href && <ChevronRight size={18} />}
    </>
  );
  return (
    <div className="record-item">
      {href ? (
        <Link prefetch={false} className="record-line" href={href}>
          {row}
        </Link>
      ) : (
        <div className="record-line">{row}</div>
      )}
      {children}
    </div>
  );
}
export function Empty({ lang }: { lang: Language }) {
  return (
    <p className="empty">
      {translate(lang)('No records to display.', 'لا توجد سجلات لعرضها.')}
    </p>
  );
}
export function Pager({
  lang,
  path,
  page,
  more,
  filter,
}: {
  lang: Language;
  path: string;
  page: number;
  more: boolean;
  filter?: string;
}) {
  const tr = translate(lang),
    href = (p: number) =>
      path +
      '?page=' +
      p +
      (filter ? '&filter=' + encodeURIComponent(filter) : '');
  return (
    (page > 1 || more) && (
      <div className="pager">
        {page > 1 && (
          <Link prefetch={false} href={href(page - 1)}>
            {tr('Previous', 'السابق')}
          </Link>
        )}
        <small>
          {tr('Page', 'صفحة')} {page}
        </small>
        {more && page < 10000 && (
          <Link prefetch={false} href={href(page + 1)}>
            {tr('Next', 'التالي')}
          </Link>
        )}
      </div>
    )
  );
}
export function FilesList({
  lang,
  files,
}: {
  lang: Language;
  files: { fileName: string; uploadedAt: string; isVerified: boolean }[];
}) {
  const tr = translate(lang);
  return (
    <>
      <h2>{tr('Attachments', 'المرفقات')}</h2>
      {!files.length ? (
        <Empty lang={lang} />
      ) : (
        files.map((f, i) => (
          <Item
            key={i}
            title={<bdi>{f.fileName}</bdi>}
            detail={when(lang, f.uploadedAt)}
            tag={
              f.isVerified
                ? tr('Verified', 'تم التحقق')
                : tr('Unverified', 'لم يتم التحقق')
            }
          />
        ))
      )}
      <Link href="/contact" className="text-link">
        {tr('Contact the firm for a copy', 'اتصل بالمكتب لطلب نسخة')}
      </Link>
    </>
  );
}
