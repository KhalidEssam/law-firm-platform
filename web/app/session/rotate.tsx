'use client';

import { useState } from 'react';

export function Rotate({
  label,
  unsupported,
}: {
  label: string;
  unsupported: string;
}) {
  const [busy, setBusy] = useState(false);
  const [warning, setWarning] = useState(false);
  async function rotate() {
    if (busy) return;
    if (!navigator.locks) {
      setWarning(true);
      return;
    }
    setBusy(true);
    try {
      // Keep the lock through receipt of Set-Cookie. Never queue or retry a rotation.
      await navigator.locks.request(
        'tf-session-rotation',
        { ifAvailable: true },
        async (lock) => {
          if (!lock) {
            setWarning(true);
            return;
          }
          const response = await fetch('/session/rotate', {
            method: 'POST',
            cache: 'no-store',
            redirect: 'error',
            credentials: 'same-origin',
            headers: { 'x-session-control': 'rotate' },
          });
          if (response.status === 204) {
            window.location.replace('/session');
            return;
          }
          const { error } = await response.json();
          window.location.replace(
            '/session?error=' + encodeURIComponent(error),
          );
        },
      );
    } catch {
      window.location.replace('/session?error=unavailable');
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <button
        type="button"
        className="text-link"
        onClick={rotate}
        disabled={busy}
      >
        {label}
      </button>
      {warning && <p role="alert">{unsupported}</p>}
    </>
  );
}
