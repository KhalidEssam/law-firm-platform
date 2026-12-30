'use client';
import Image from 'next/image';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { Globe2, Menu, UserRound, X } from 'lucide-react';
import {
  firm,
  nav,
  translate,
  type Language,
  findService,
} from '@/lib/content';

export function Header({
  lang,
  switchLocale,
  signedIn,
}: {
  lang: Language;
  switchLocale: (data: FormData) => Promise<void>;
  signedIn: boolean;
}) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const tr = translate(lang);
  const close = () => setOpen(false);
  useEffect(() => {
    const desktop = window.matchMedia('(min-width: 1021px)');
    const resetMenu = () => setOpen(false);
    desktop.addEventListener('change', resetMenu);
    return () => desktop.removeEventListener('change', resetMenu);
  }, []);
  return (
    <header
      onKeyDown={(event) => {
        if (event.key === 'Escape' && open) {
          close();
          trigger.current?.focus();
        }
      }}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) close();
      }}
    >
      <div className="wrap bar">
        <Link href="/" onClick={close} className="brand" aria-label={firm}>
          <Image
            unoptimized
            priority
            src="/brand/target-firm-mark.svg"
            width={54}
            height={54}
            alt={firm}
          />
          <bdi dir="ltr">{firm}</bdi>
        </Link>
        <button
          type="button"
          className="toggle"
          ref={trigger}
          aria-label={
            open
              ? tr('Close menu', 'إغلاق القائمة')
              : tr('Open menu', 'فتح القائمة')
          }
          aria-controls="navigation"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          {open ? <X /> : <Menu />}
        </button>
        <nav
          id="navigation"
          className={open ? 'expanded' : ''}
          aria-label={tr('Main', 'الرئيسية')}
        >
          {nav.map(([url, en, ar]) => {
            const href = url === '/blog' ? tr('/blog', '/ar/blog') : url;
            const active =
              href === path ||
              (url === '/blog' && path.startsWith(href + '/')) ||
              (href === '/services' && findService(path.slice(1))) ||
              (href === '/memberships' && path.startsWith('/memberships/'));
            return (
              <Link
                href={href}
                onClick={close}
                aria-current={
                  active ? (href === path ? 'page' : 'location') : undefined
                }
                key={href}
              >
                {tr(en, ar)}
              </Link>
            );
          })}
        </nav>
        <div className="tools">
          <form action={switchLocale}>
            <input type="hidden" name="path" value={path} />
            <button className="locale" onClick={close} lang={tr('ar', 'en')}>
              <Globe2 size={18} />
              {tr('العربية', 'English')}
            </button>
          </form>
          <Link
            className="sign"
            href={signedIn ? '/onboarding' : '/sign-in'}
            prefetch={false}
            onClick={close}
          >
            <UserRound size={17} />
            {signedIn ? tr('Account', 'حسابي') : tr('Sign in', 'تسجيل الدخول')}
          </Link>
        </div>
      </div>
    </header>
  );
}
