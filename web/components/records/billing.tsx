import Link from 'next/link';
import { translate } from '@/lib/content';
import { size, ensure } from '@/lib/records/api';
import { refundable, paidDebits } from '@/lib/records/contracts';
import { when } from '../portal/queues';
import { Control } from './control';
import { Empty, Item, Pager, term, type Props, url, name } from './shared';
import { parents } from './plans';

export async function finance(props: Props) {
  const { lang, formKey, api, page, area, id, grants } = props;
  const tr = translate(lang);
  const money = (v: { amount: number; currency: string }) => (
    <bdi>
      {new Intl.NumberFormat(lang, {
        style: 'currency',
        currency: v.currency,
        currencyDisplay: 'code',
        maximumFractionDigits: 10,
      }).format(v.amount)}
    </bdi>
  );
  const slice = <T,>(rows: T[]) => rows.slice((page - 1) * size, page * size);
  const pages = (length: number) => (
    <>
      {!length && <Empty lang={lang} />}
      <Pager {...{ lang, path: url(area), page, more: page * size < length }} />
    </>
  );
  const back = (
    <Link
      className="text-link"
      prefetch={false}
      href={area === 'invoices' ? '/portal/billing' : url(area)}
    >
      {tr('Back to list', 'العودة إلى القائمة')}
    </Link>
  );
  if (area === 'billing' || area === 'invoices') {
    const m = await api.membership();
    if (!m) {
      ensure(!id);
      return (
        <section className="portal-box">
          <p>
            {tr(
              'No active membership to show invoices for.',
              'لا توجد عضوية نشطة لعرض فواتيرها.',
            )}
          </p>
          <Link
            className="text-link"
            prefetch={false}
            href="/portal/transactions"
          >
            {name(lang, 'transactions')}
          </Link>
        </section>
      );
    }
    const rows = await api.invoices(m, id);
    if (id) {
      const r = rows[0];
      return (
        <>
          {back}
          <section className="portal-box">
            <h2>
              <bdi>{r.invoiceNumber}</bdi>
            </h2>
            <Item title={money(r)} tag={term(lang, r.status)} />
            <Item
              title={tr('Issued', 'تاريخ الإصدار')}
              detail={when(lang, r.createdAt)}
            />
            <Item
              title={tr('Due date', 'تاريخ الاستحقاق')}
              detail={when(lang, r.dueDate)}
              tag={r.isOverdue && tr('Overdue', 'متأخرة')}
            />
            <Link href="/contact" className="text-link">
              {tr('Ask about this invoice', 'استفسر عن هذه الفاتورة')}
            </Link>
          </section>
        </>
      );
    }
    return (
      <section className="portal-box">
        <h2>{tr('Membership invoices', 'فواتير العضوية')}</h2>
        {slice(rows).map((r) => (
          <Item
            key={r.id}
            href={'/portal/invoices/' + r.id}
            title={
              <>
                <bdi>{r.invoiceNumber}</bdi> · {money(r)}
              </>
            }
            detail={tr('Due', 'الاستحقاق') + ' · ' + when(lang, r.dueDate)}
            tag={term(lang, r.status)}
          />
        ))}
        {pages(rows.length)}
      </section>
    );
  }
  if (area === 'payment-methods') {
    const { items, more, preferred } = await api.methods(page);
    return (
      <section className="portal-box">
        <h2>{tr('Active methods', 'الوسائل النشطة')}</h2>
        {!items.length && !preferred && <Empty lang={lang} />}
        {(preferred ? [preferred, ...items] : items).map((r) => (
          <Item
            key={r.id}
            title={
              <>
                {term(lang, r.type)}{' '}
                {r.maskedDetails && <bdi dir="ltr">•••• {r.maskedDetails}</bdi>}
              </>
            }
            detail={
              r.isExpiringSoon ? tr('Expiring soon', 'تنتهي قريبًا') : undefined
            }
            tag={r.isDefault && tr('Default', 'الافتراضية')}
          />
        ))}
        <Pager {...{ lang, page, path: url(area), more }} />
        <p>
          {tr(
            'Contact the firm to change a payment method. Never send card details in a ticket.',
            'تواصل مع المكتب لتغيير وسيلة الدفع. لا تُرسل بيانات البطاقة في تذاكر الدعم.',
          )}
        </p>
      </section>
    );
  }
  if (area === 'transactions') {
    const rows = await api.billing(area, id);
    if (id) {
      const r = rows[0],
        eligible = refundable(r, await api.billing('refunds'));
      return (
        <>
          {back}
          <section className="portal-box">
            <h2>{term(lang, r.type)}</h2>
            <Item
              title={money(r)}
              detail={when(lang, r.createdAt)}
              tag={term(lang, r.status)}
            />
            {eligible ? (
              <Control
                {...{ lang, formKey }}
                target={{ op: 'refund', id }}
                label={tr('Request refund', 'طلب استرداد')}
                warning={tr(
                  'Send this request for review. Approval and payment are separate.',
                  'إرسال هذا الطلب للمراجعة. الموافقة والدفع خطوتان منفصلتان.',
                )}
              >
                <label>
                  {tr('Requested amount', 'المبلغ المطلوب')} ({r.currency})
                  <input
                    type="number"
                    name="amount"
                    step="0.01"
                    min="0.01"
                    max={r.amount}
                    required
                  />
                </label>
                <label>
                  {tr(
                    'Reason (10 characters minimum)',
                    'السبب (١٠ أحرف على الأقل)',
                  )}
                  <textarea
                    name="reason"
                    rows={4}
                    dir="auto"
                    required
                    minLength={10}
                    maxLength={1000}
                  />
                </label>
              </Control>
            ) : (
              <p>
                {tr(
                  'Online refund requests are unavailable for this transaction.',
                  'طلبات الاسترداد الإلكترونية غير متاحة لهذه المعاملة.',
                )}
              </p>
            )}
            <Link className="text-link" prefetch={false} href="/portal/refunds">
              {tr('Refund history', 'سجل الاسترداد')}
            </Link>
          </section>
        </>
      );
    }
    return (
      <section className="portal-box">
        <h2>{tr('Transaction history', 'سجل المعاملات')}</h2>
        {paidDebits(rows).map((sum) => (
          <p key={sum.currency} className="minutes">
            {tr('Paid debits before refunds', 'المدفوعات قبل الاسترداد')} ·{' '}
            <strong>{money(sum)}</strong>
          </p>
        ))}
        {slice(rows).map((r) => (
          <Item
            key={r.id}
            title={
              <>
                {term(lang, r.type)} · {money(r)}
              </>
            }
            detail={when(lang, r.createdAt)}
            href={url(area) + '/' + r.id}
            tag={term(lang, r.status)}
          />
        ))}
        {pages(rows.length)}
      </section>
    );
  }
  if (area === 'refunds') {
    const rows = await api.billing(area, id);
    return (
      <>
        {id && back}
        <section className="portal-box">
          <h2>{tr('Refund requests', 'طلبات الاسترداد')}</h2>
          {slice(rows).map((r) => (
            <Item
              key={r.id}
              title={money(r)}
              detail={when(lang, r.createdAt)}
              href={id ? undefined : url(area) + '/' + r.id}
              tag={term(lang, r.status)}
            >
              {id && (
                <>
                  <p dir="auto" className="verbatim">
                    {r.reason}
                  </p>
                  {r.reviewedAt && (
                    <Item
                      title={tr('Reviewed', 'تمت المراجعة')}
                      detail={when(lang, r.reviewedAt)}
                    />
                  )}
                  {r.processedAt && (
                    <Item
                      title={tr('Processed', 'تمت المعالجة')}
                      detail={when(lang, r.processedAt)}
                    />
                  )}
                  {r.transactionLogId && (
                    <Link
                      prefetch={false}
                      className="text-link"
                      href={'/portal/transactions/' + r.transactionLogId}
                    >
                      {tr('Related transaction', 'المعاملة المرتبطة')}
                    </Link>
                  )}
                </>
              )}
            </Item>
          ))}
          {!id && pages(rows.length)}
        </section>
      </>
    );
  }
  if (id === 'new')
    return (
      <>
        {back}
        {await parents(props)}
      </>
    );
  const rows = await api.billing('disputes', id);
  return (
    <>
      {id && back}
      <section className="portal-box">
        <div className="record-line">
          <h2>{tr('Billing disputes', 'النزاعات المالية')}</h2>
          {!id &&
            grants.some((g) =>
              ['consultation:read', 'case:read', 'opinion:read'].includes(g),
            ) && (
              <Link
                prefetch={false}
                className="action"
                href="/portal/disputes/new"
              >
                {tr('New dispute', 'نزاع جديد')}
              </Link>
            )}
        </div>
        {slice(rows).map((r) => (
          <Item
            key={r.id}
            title={<bdi>{r.reason}</bdi>}
            detail={when(lang, r.createdAt)}
            href={id ? undefined : url(area) + '/' + r.id}
            tag={term(lang, r.status)}
          >
            {id && (
              <>
                <p dir="auto" className="verbatim">
                  {r.description}
                </p>
                <Item
                  title={tr('Last update', 'آخر تحديث')}
                  detail={when(lang, r.updatedAt)}
                />
                {r.escalatedAt && (
                  <Item
                    title={tr('Escalated', 'تم التصعيد')}
                    detail={when(lang, r.escalatedAt)}
                  />
                )}
                {r.resolvedAt && (
                  <Item
                    title={tr('Resolution', 'الحل')}
                    detail={
                      <>
                        {when(lang, r.resolvedAt)} · <bdi>{r.resolution}</bdi>
                      </>
                    }
                  />
                )}
                {['open', 'under_review', 'escalated'].includes(r.status) && (
                  <Control
                    {...{ lang, formKey }}
                    target={{ op: 'evidence', id, version: r.updatedAt }}
                    label={tr('Add statement', 'إضافة إفادة')}
                    warning={tr(
                      'Attach a written statement to this dispute.',
                      'أرفق إفادة مكتوبة بهذا النزاع.',
                    )}
                  >
                    <label>
                      {tr('Statement', 'الإفادة')}
                      <textarea
                        name="note"
                        dir="auto"
                        maxLength={2000}
                        rows={4}
                        required
                      />
                    </label>
                  </Control>
                )}
              </>
            )}
          </Item>
        ))}
        {!id && pages(rows.length)}
      </section>
    </>
  );
}
