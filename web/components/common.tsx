import Link from 'next/link';
import { ArrowRight, Phone } from 'lucide-react';
import { phone } from '@/lib/content';
import type { ReactNode } from 'react';

export function Call() {
  return (
    <a className="call" href={phone.href}>
      <Phone size={20} />
      <bdi dir="ltr">{phone.number}</bdi>
    </a>
  );
}

export function Action({
  href,
  children,
}: {
  href: string;
  children: ReactNode;
}) {
  return (
    <Link className="action" href={href}>
      {children}
      <ArrowRight size={20} />
    </Link>
  );
}
