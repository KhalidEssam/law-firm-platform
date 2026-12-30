import 'server-only';
import { capability, type RecordSection } from './customer-records';
import type { Section } from './customer-services';
import { cache } from 'react';
import { cookies, headers } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import {
  currentSession,
  serviceRead,
  recordRead,
  customerDashboard,
  customerProfile,
  devices,
  ownTickets,
  sessionName,
  sessionSettings,
} from './application-sessions';
import { loginSession, loginSettings } from './session';

// Request-local only. Keep both credentials out of page props and client components.
export const isolatedContext = cache(async () => {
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
  const state =
    context.token && (context.settings.accounts?.login ?? true)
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
  if (
    context.settings.accounts &&
    (!context.settings.accounts.login || area === 'ownTickets')
  )
    notFound();
  const { state } = session;
  if (!state || !context.token) {
    if (area === 'ownTickets') redirect('/session');
    return { error: null, signedIn: false } as const;
  }
  if (!state.ok) {
    if (state.error === 'expired') redirect('/session/expired');
    return { error: state.error, signedIn: false } as const;
  }
  if (context.settings.accounts) {
    if (!context.settings.accounts.devices)
      return {
        signedIn: true,
        error: null,
        dashboard:
          context.settings.accounts.profile && state.data.customer?.dashboard,
        ownTickets: false,
      } as const;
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
    dashboard:
      context.settings.workspace &&
      (context.settings.accounts?.profile ?? true) &&
      state.data.customer?.dashboard,
    ownTickets: !context.settings.accounts && state.data.ownTickets,
    signedIn: true,
    error: result.ok ? null : result.error,
  };
}

async function customerAccess(
  section: 'dashboard' | 'profile' | Section | ReturnType<typeof capability>,
) {
  const ctx = await isolatedContext();
  if (!ctx?.settings.workspace) notFound();
  if (
    ctx.settings.accounts &&
    (!ctx.settings.accounts.profile ||
      !['dashboard', 'profile'].includes(section))
  )
    notFound();
  if (!ctx.token) redirect('/session');
  const session = await webSession();
  if (session.mode !== 'application-session' || !session.state) notFound();
  const state = session.state;
  if (!state.ok) {
    if (state.error === 'expired') redirect('/session/expired');
    return { ok: false, error: state.error } as const;
  }
  if (!state.data.customer?.[section])
    return { ok: false, error: 'denied' } as const;
  return {
    ok: true,
    ctx: { settings: ctx.settings, token: ctx.token },
    state,
  } as const;
}

export async function recordsEnabled() {
  const ctx = await isolatedContext();
  return !!ctx?.settings.workspace;
}
export async function recordView(
  section: RecordSection,
  page = 1,
  id?: string,
) {
  const access = await customerAccess(capability(section));
  if (!access.ok) return access;
  const result = await recordRead(
    access.ctx.settings,
    access.ctx.token,
    section,
    page,
    id,
  );
  if (!result.ok && result.error === 'expired') redirect('/session/expired');
  return result;
}
export async function serviceView(section: Section, page = 1, id?: string) {
  const access = await customerAccess(section);
  if (!access.ok) return access;
  const result = await serviceRead(
    access.ctx.settings,
    access.ctx.token,
    section,
    page,
    id,
  );
  if (!result.ok && result.error === 'expired') redirect('/session/expired');
  return result;
}
export async function customerView(section: 'dashboard' | 'profile') {
  const access = await customerAccess(section);
  if (!access.ok) return access;
  const { ctx, state } = access;
  const result =
    section === 'dashboard'
      ? await customerDashboard(ctx.settings, ctx.token)
      : await customerProfile(ctx.settings, ctx.token);
  if (!result.ok) {
    if (result.error === 'expired') redirect('/session/expired');
    return result;
  }
  return { ok: true, data: result.data, capabilities: state.data } as const;
}
