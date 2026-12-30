import { releasePolicy } from '../account-policy.mjs';
import { isolatedContext, webSession } from '@/lib/auth/web-session';
import type { Metadata } from 'next';
import Link from 'next/link';
import '@fontsource-variable/dm-sans';
import '@fontsource-variable/newsreader/standard.css';
import '@fontsource-variable/newsreader/standard-italic.css';
import '@fontsource-variable/noto-sans-arabic';
import './globals.css';
import './account.css';
import './public.css';
import { Header } from '@/components/header';
import { Call } from '@/components/common';
import { firm, translate } from '@/lib/content';
import { changeLanguage, language } from '@/lib/locale';

export const metadata: Metadata = {
  title: { default: firm, template: '%s | ' + firm },
  icons: {
    icon: {
      url: '/brand/target-firm-icon.svg',
      type: 'image/svg+xml',
      sizes: 'any',
    },
  },
};
export default async function Layout({
  children,
}: {
  children: React.ReactNode;
}) {
  const [lang, current] = await Promise.all([language(), webSession()]);
  const accounts = releasePolicy(process.env);
  const pausedSession =
    accounts?.login === false && !!(await isolatedContext())?.token;
  const tr = translate(lang);
  return (
    <html lang={lang} dir={tr('ltr', 'rtl')} data-scroll-behavior="smooth">
      <body>
        <a href="#main" className="skip">
          {tr('Skip to content', 'تخطّ إلى المحتوى')}
        </a>
        {process.env.PUBLIC_CATALOG_PREVIEW === 'true' && (
          <aside className="preview-label">
            {tr(
              'Staging preview · Sample plans and prices · Sign-in disabled',
              'نسخة تجريبية · الخطط والأسعار للتجربة فقط · تسجيل الدخول غير متاح',
            )}
          </aside>
        )}
        <Header
          accounts={!!accounts}
          login={accounts?.login ?? true}
          signedIn={current.signedIn}
          isolated={current.mode === 'application-session'}
          lang={lang}
          switchLocale={changeLanguage}
        />
        {pausedSession && (
          <form className="wrap" method="post" action="/session/current">
            <button className="text-link" type="submit">
              {tr('Sign out here', 'تسجيل الخروج من هنا')}
            </button>
          </form>
        )}
        <main id="main" tabIndex={-1}>
          {children}
        </main>
        <footer>
          <div className="wrap">
            <bdi dir="ltr">© {firm}</bdi>
            <Link href="/about">{tr('About', 'عن المكتب')}</Link>
            <Link href="/contact">{tr('Contact', 'اتصل بنا')}</Link>
            <Link href="/help">{tr('Help', 'المساعدة')}</Link>
            <Call />
          </div>
        </footer>
      </body>
    </html>
  );
}
