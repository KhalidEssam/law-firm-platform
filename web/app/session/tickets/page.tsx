import Link from 'next/link';
import { LifeBuoy } from 'lucide-react';
import { Intro, Reading } from '@/components/public';
import { RecordsPage } from '../records';
import type { ListProps } from '../services';
import { recordsEnabled, sessionView } from '@/lib/auth/web-session';
import { language } from '@/lib/locale';
import { translate } from '@/lib/content';
import { Notice } from '../notice';

export default async function Tickets({ searchParams }: ListProps) {
  if (await recordsEnabled())
    return <RecordsPage section="tickets" page={(await searchParams).page} />;
  const view = await sessionView('ownTickets');
  const lang = await language(),
    tr = translate(lang);
  const labels = {
    open: tr('Open', 'مفتوحة'),
    in_progress: tr('In progress', 'قيد المعالجة'),
    resolved: tr('Resolved', 'تم الحل'),
    closed: tr('Closed', 'مغلقة'),
  };
  const date = new Intl.DateTimeFormat(lang === 'ar' ? 'ar-EG' : 'en-GB', {
    dateStyle: 'medium',
    timeZone: 'Africa/Cairo',
  });
  return (
    <>
      <Intro
        title={tr('My support tickets', 'تذاكر الدعم الخاصة بي')}
        icon={LifeBuoy}
        text={tr(
          'View up to ten recent tickets. Dates are shown in Cairo time.',
          'اعرض حتى عشر تذاكر حديثة. التواريخ بتوقيت القاهرة.',
        )}
      />
      <Reading>
        <Notice error={view.error} lang={lang} />
        {'tickets' in view &&
          view.tickets &&
          (view.tickets.length === 0 ? (
            <p>
              {tr('You have no support tickets.', 'لا توجد تذاكر دعم لديك.')}
            </p>
          ) : (
            <ul>
              {view.tickets.map((row) => (
                <li key={row.ticketNumber}>
                  <bdi dir="ltr">{row.ticketNumber}</bdi> · {labels[row.status]}{' '}
                  ·{' '}
                  <time dateTime={row.createdAt}>
                    {date.format(new Date(row.createdAt))}
                  </time>
                </li>
              ))}
            </ul>
          ))}
        <Link prefetch={false} href="/session" className="text-link">
          {tr('Manage sessions', 'إدارة الجلسات')}
        </Link>
      </Reading>
    </>
  );
}
