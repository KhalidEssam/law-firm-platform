import { ProfileChanges } from './changes';
import { LastReceipt } from './pending';
import Link from 'next/link';
import {
  ArrowUpRight,
  CircleUserRound,
  LayoutDashboard,
  LifeBuoy,
  MonitorCheck,
} from 'lucide-react';
import { Intro, Reading } from '@/components/public';
import { customerView } from '@/lib/auth/web-session';
import { language } from '@/lib/locale';
import { translate } from '@/lib/content';
import { RecordLinks } from './records';
import { WorkspaceLinks } from './services';
import { Notice } from './notice';
import styles from './customer.module.css';

export async function CustomerPage({
  section,
}: {
  section: 'dashboard' | 'profile';
}) {
  const accounts = process.env.TARGET_RELEASE_PROFILE === 'accounts';
  const view = await customerView(section);
  const lang = await language(),
    tr = translate(lang);
  const profile = section === 'profile';
  const dashboardTitle = tr('My dashboard', 'لوحة حسابي'),
    profileTitle = tr('My profile', 'ملفي الشخصي');
  const missing = tr('Not provided', 'غير متوفر');
  const verification = (ok: boolean) =>
    ok ? tr('Verified', 'تم التأكيد') : tr('Unverified', 'غير مؤكد');
  const sessions = tr('Manage sign-ins', 'إدارة جلسات الدخول');
  return (
    <>
      <Intro
        title={profile ? profileTitle : dashboardTitle}
        icon={profile ? CircleUserRound : LayoutDashboard}
        text={
          profile && view.ok && view.capabilities.customer?.editProfile
            ? tr(
                'Review or update your account details.',
                'راجع بيانات حسابك أو حدّثها.',
              )
            : profile
              ? tr(
                  'Review the personal details on your account. Contact the firm to request a correction.',
                  'راجع بيانات حسابك الشخصية. تواصل مع المكتب لطلب تصحيحها.',
                )
              : tr(
                  'Check your verification status and manage your sign-ins.',
                  'راجع حالة التحقق من حسابك وأدِر جلسات الدخول.',
                )
        }
      />
      <Reading>
        {!view.ok ? (
          <>
            <Notice error={view.error} lang={lang} />
            <Link className="text-link" href="/session" prefetch={false}>
              {sessions}
            </Link>
          </>
        ) : (
          <>
            <section className={styles.summary}>
              <h2>
                {profile
                  ? tr('Account details', 'بيانات الحساب')
                  : tr('Account overview', 'ملخص الحساب')}
              </h2>
              <dl className={styles.details}>
                <div>
                  <dt>{tr('Full name', 'الاسم الكامل')}</dt>
                  <dd>
                    <bdi>{view.data.fullName || missing}</bdi>
                  </dd>
                </div>
                {'city' in view.data && (
                  <>
                    <div>
                      <dt>{tr('City', 'المدينة')}</dt>
                      <dd>
                        <bdi>{view.data.city || missing}</bdi>
                      </dd>
                    </div>
                    <div>
                      <dt>{tr('Profession', 'المهنة')}</dt>
                      <dd>
                        <bdi>{view.data.profession || missing}</bdi>
                      </dd>
                    </div>
                  </>
                )}
                <div>
                  <dt>{tr('Email', 'البريد الإلكتروني')}</dt>
                  <dd>{verification(view.data.emailVerified)}</dd>
                </div>
                <div>
                  <dt>{tr('Mobile', 'الهاتف المحمول')}</dt>
                  <dd>{verification(view.data.mobileVerified)}</dd>
                </div>
                {'activeSessions' in view.data && (
                  <div>
                    <dt>{tr('Active sign-ins', 'الجلسات النشطة')}</dt>
                    <dd>
                      {new Intl.NumberFormat(lang).format(
                        view.data.activeSessions,
                      )}
                    </dd>
                  </div>
                )}
              </dl>
            </section>
            {!accounts &&
              view.capabilities.customer?.editProfile &&
              ('city' in view.data ? (
                <ProfileChanges lang={lang} data={view.data} />
              ) : (
                <LastReceipt
                  label={tr('Check my last submission', 'التحقق من آخر طلب')}
                />
              ))}
            {!accounts && !profile && view.capabilities.customer && (
              <>
                <WorkspaceLinks
                  lang={lang}
                  access={view.capabilities.customer}
                />
                <RecordLinks lang={lang} access={view.capabilities.customer} />
              </>
            )}
            <nav
              className={styles.links}
              aria-label={tr('Customer account', 'حساب العميل')}
            >
              {!profile &&
                process.env.TARGET_CUSTOMER_SUBMISSIONS === 'local' && (
                  <Link prefetch={false} href="/session/services">
                    <LayoutDashboard />
                    {tr('Request a legal service', 'طلب خدمة قانونية')}
                    <ArrowUpRight />
                  </Link>
                )}
              {view.capabilities.customer?.[
                profile ? 'dashboard' : 'profile'
              ] && (
                <Link
                  prefetch={false}
                  href={profile ? '/session/dashboard' : '/session/profile'}
                >
                  {profile ? <LayoutDashboard /> : <CircleUserRound />}
                  {profile ? dashboardTitle : profileTitle}
                  <ArrowUpRight />
                </Link>
              )}
              <Link prefetch={false} href="/session">
                <MonitorCheck />
                {sessions}
                <ArrowUpRight />
              </Link>
              {!accounts && view.capabilities.ownTickets && (
                <Link prefetch={false} href="/session/tickets">
                  <LifeBuoy />
                  {tr('My support tickets', 'تذاكر الدعم الخاصة بي')}
                  <ArrowUpRight />
                </Link>
              )}
            </nav>
          </>
        )}
      </Reading>
    </>
  );
}
