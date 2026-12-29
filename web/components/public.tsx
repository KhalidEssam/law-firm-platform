import { ArrowRight, Scale, type LucideIcon } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { translate, type Language } from '@/lib/content';
import { Call } from './common';
import { Chapter, Skyline } from './public-motion';

export function Intro({
  title,
  text,
  icon: Icon = Scale,
  children,
}: {
  title: ReactNode;
  text?: string;
  icon?: LucideIcon;
  children?: ReactNode;
}) {
  return (
    <Skyline>
      <div className="opening">
        <div className="balance" aria-hidden="true">
          <Icon size={30} />
        </div>
        <h1 id="welcome" dir="auto">
          {title}
        </h1>
        {text && <p dir="auto">{text}</p>}
        {children}
      </div>
    </Skyline>
  );
}

export function Reading({
  children,
  wide = false,
}: {
  children: ReactNode;
  wide?: boolean;
}) {
  return (
    <div className={wide ? 'page-copy wide' : 'page-copy'}>
      <Chapter>{children}</Chapter>
    </div>
  );
}

export function TextLink({
  href,
  children,
}: {
  href: string;
  children: ReactNode;
}) {
  return (
    <Link href={href} className="text-link">
      {children}
      <ArrowRight size={18} />
    </Link>
  );
}

export function ContactBand({ lang }: { lang: Language }) {
  const tr = translate(lang);
  return (
    <section className="contact-note">
      <Chapter>
        <h2>{tr('Prefer to speak directly?', 'هل تفضّل التحدّث مباشرة؟')}</h2>
        <p>
          {tr(
            'Call the firm to discuss where to start.',
            'اتصل بالمكتب لمعرفة الخطوة الأولى.',
          )}
        </p>
        <Call />
      </Chapter>
    </section>
  );
}
