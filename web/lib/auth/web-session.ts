import 'server-only';
import { cache } from 'react';
import { cookies, headers } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import {
  currentSession,
  devices,
  ownTickets,
  sessionName,
  sessionSettings,
} from './application-sessions';
import { loginSession, loginSettings } from './session';

// Request-local only. Keep both credentials out of page props and client components.
const isolatedContext = cache(async () => {
  const h = await headers();
  const settings = sessionSettings(
    process.env,
    h.get('host'),
    h.get('x-session-client'),
  );
  if (!settings) return null;
  return { settings, token: (await cookies()).get(sessionName)?.value };
});

export const webSession = cache(async () => {
  const context = await isolatedContext();
  if (!context) {
    const current = await loginSession();
    return {
      mode: loginSettings?.mode ?? ('disabled' as const),
      signedIn: !!current && !current.expired,
    };
  }
  const state = context.token
    ? await currentSession(context.settings, context.token)
    : null;
  return {
    mode: 'application-session' as const,
    signedIn: state?.ok === true,
    state,
  };
});

export async function sessionView(area: 'devices' | 'ownTickets') {
  const session = await webSession();
  const context = await isolatedContext();
  if (!context || session.mode !== 'application-session') notFound();
  const { state } = session;
  if (!state || !context.token) {
    if (area === 'ownTickets') redirect('/session');
    return { error: null, signedIn: false } as const;
  }
  if (!state.ok) {
    if (state.error === 'expired') redirect('/session/expired');
    return { error: state.error, signedIn: false } as const;
  }
  if (area === 'ownTickets') {
    if (!state.data.ownTickets)
      return { error: 'denied', signedIn: true } as const;
    const result = await ownTickets(context.settings, context.token);
    if (result.ok)
      return { tickets: result.data, signedIn: true, error: null } as const;
    if (result.error === 'expired') redirect('/session/expired');
    return { error: result.error, signedIn: true } as const;
  }
  const result = await devices(context.settings, context.token);
  if (!result.ok && result.error === 'expired') redirect('/session/expired');
  return {
    devices: result.ok ? result.data : undefined,
    ownTickets: state.data.ownTickets,
    signedIn: true,
    error: result.ok ? null : result.error,
  };
}
