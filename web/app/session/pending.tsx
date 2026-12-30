'use client';
import { useRouter } from 'next/navigation';
import { useState, useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';
export function Pending({
  children,
  label,
  busy,
  op,
  receipt,
  className,
}: {
  children: ReactNode;
  label: string;
  busy: string;
  op: string;
  receipt: string;
  className: string;
}) {
  const [sending, setSending] = useState(false);
  return (
    <form
      action="/session/change"
      method="post"
      data-change={op}
      className={className}
      onSubmit={(e) => {
        if (sending) {
          e.preventDefault();
          return;
        }
        setSending(true);
        try {
          sessionStorage.setItem('customer-receipt', receipt);
        } catch {
          /* Submission can continue without tab storage. */
        }
      }}
    >
      {children}
      <button disabled={sending} aria-live="polite" type="submit">
        {sending ? busy : label}
      </button>
    </form>
  );
}
const subscribe = () => () => {};
function last() {
  try {
    return sessionStorage.getItem('customer-receipt');
  } catch {
    return null;
  }
}
export function LastReceipt({ label }: { label: string }) {
  const router = useRouter();
  const key = useSyncExternalStore(subscribe, last, () => null);
  if (!key || !/^[a-f0-9-]{36}$/.test(key)) return null;
  return (
    <button
      type="button"
      className="text-link"
      onClick={() => router.push('/session/recovery/' + key)}
    >
      {label}
    </button>
  );
}
