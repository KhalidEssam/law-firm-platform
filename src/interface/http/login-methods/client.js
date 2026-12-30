import { Auth0Client } from './auth0.js';

const root = '/account/login-methods';
const methods = '/users/me/identities';
const challenges = '/users/me/identity-challenges/';
const content = document.querySelector('#content');
const status = document.querySelector('#status');
const labels = {
  link: 'Connect',
  relink: 'Restore',
  unlink: 'Remove',
  set_primary: 'Make primary',
};
let settings, auth, token, active, removed, flow, timer;
let busy = false;

function element(tag, text, style) {
  const el = document.createElement(tag);
  if (text) el.textContent = text;
  if (style) el.className = style;
  return el;
}
function group(...items) {
  const box = element('div', null, 'actions');
  box.append(...items);
  return box;
}
function card(title, ...children) {
  const box = element('section');
  box.append(element('h2', title), ...children);
  content.append(box);
  return box;
}
function button(text, handler, style) {
  const control = element('button', text, style);
  control.onclick = () => run(handler);
  return control;
}
function select(label, items) {
  const field = element('label', label);
  const input = element('select');
  for (const { id, label } of items) input.add(new Option(label, id));
  field.append(input);
  return { field, input };
}
function render(message) {
  clearTimeout(timer);
  status.textContent = message;
  content.replaceChildren();
}
async function run(handler) {
  if (busy) return;
  busy = true;
  clearTimeout(timer);
  content.inert = true;
  try {
    await handler();
  } catch (error) {
    recover(error);
  } finally {
    busy = false;
    content.inert = false;
  }
}
async function request(path, method = 'GET', body, proof) {
  const headers = {};
  if (token) headers.Authorization = 'Bearer ' + token;
  if (proof) headers['X-Identity-Challenge'] = proof;
  if (body) headers['Content-Type'] = 'application/json';
  const response = await fetch(path, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
    credentials: 'same-origin',
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(25000),
  });
  if (!response.ok)
    throw Object.assign(new Error('Request failed'), {
      status: response.status,
    });
  return response.status === 204 ? null : response.json();
}
function signedOut(message) {
  token = auth = flow = active = removed = undefined;
  render(message);
  card(
    'Sign in to continue',
    element(
      'p',
      'Use a connected login. Allow the sign-in window and keep this page open until you finish.',
    ),
    button('Sign in', login),
  );
}
async function login() {
  status.textContent = 'Complete sign-in in the Auth0 window.';
  auth = new Auth0Client({
    domain: settings.domain,
    clientId: settings.clientId,
    cacheLocation: 'memory',
    useRefreshTokens: false,
    authorizationParams: {
      audience: settings.audience,
      redirect_uri: settings.origin + root,
      scope: 'openid',
    },
  });
  try {
    token = await auth.getTokenWithPopup(
      { authorizationParams: { prompt: 'login', max_age: 0 } },
      { timeoutInSeconds: 180 },
    );
    if (!token) throw new Error();
  } catch (error) {
    error.popup?.close();
    return signedOut(
      'Sign-in did not finish. Allow pop-ups and try again with a connected login.',
    );
  }
  await refresh();
}
async function logout() {
  const client = auth;
  signedOut('This page has cleared your login.');
  await client.logout({ logoutParams: { returnTo: settings.origin + root } });
}
function provider(id) {
  return settings.providers.find((p) => p.id === id)?.label;
}
function describe(item) {
  const hint =
    item.hint ||
    item.email ||
    item.displayName ||
    'Added ' + new Date(item.createdAt).toLocaleDateString();
  return (
    (provider(item.provider) || item.providerDisplayName || item.provider) +
    ' · ' +
    hint
  );
}
function row(item, detail, controls) {
  const container = element('div', null, 'row');
  const name = element('div', describe(item));
  name.append(element('small', detail));
  container.append(name, controls);
  return container;
}
function survivors(target) {
  return active.filter(
    (item) =>
      item.id !== target.id && !item.requiresSignIn && provider(item.provider),
  );
}
async function refresh(message) {
  flow = undefined;
  const list = await request(methods);
  active = list.identities;
  if (active.filter((item) => item.isCurrent).length !== 1)
    return signedOut('Your login changed. Sign in again.');
  removed = settings.relink ? await request(methods + '/revoked') : [];
  overview(message);
}
function overview(
  message = 'Manage access to your account and legal records.',
) {
  render(message);
  const current = active.find((item) => item.isCurrent);
  const canVerify = !!provider(current.provider);
  const connected = card('Connected logins');
  for (const item of active) {
    const controls = group();
    const notes = [item.isPrimary ? 'Primary' : 'Secondary'];
    if (item.isCurrent) notes.push('Signed in here');
    if (item.requiresSignIn)
      notes.push(
        'Sign in with this method before making it primary or relying on it for removal.',
      );
    if (!item.isPrimary && !item.requiresSignIn && canVerify)
      controls.append(
        button('Make primary', () => prepare('set_primary', item), 'secondary'),
      );
    if (survivors(item).length)
      controls.append(
        button('Remove', () => prepare('unlink', item), 'danger'),
      );
    else if (active.length === 1) notes.push('Keep at least one login.');
    else notes.push('Verify another eligible login before removing this one.');
    connected.append(row(item, notes.join(' · '), controls));
  }
  if (canVerify) {
    const { field, input } = select('Provider', settings.providers);
    card(
      'Connect another login',
      field,
      button('Connect', () => prepare('link', { provider: input.value })),
    );
    if (removed.length) {
      const history = card('Removed logins');
      for (const item of removed)
        history.append(
          row(
            item,
            'Removed ' + new Date(item.revokedAt).toLocaleString(),
            provider(item.provider)
              ? button('Restore', () => prepare('relink', item), 'secondary')
              : element('small', 'Contact support'),
          ),
        );
    }
  } else
    card(
      'Verification unavailable',
      element('p', 'Sign in with a supported login method or contact support.'),
    );
  content.append(button('Sign out', logout, 'secondary'));
}
function prepare(operation, target) {
  const choices = survivors(target).map((item) => ({
    id: item.id,
    label: describe(item),
  }));
  const proof =
    operation === 'unlink' ? select('Login to verify and keep', choices) : null;
  render('Review this change before verification.');
  const title =
    operation === 'link' ? provider(target.provider) : describe(target);
  const box = card(labels[operation] + ' · ' + title);
  if (proof) {
    box.append(proof.field);
    if (target.isPrimary)
      box.append(
        element('p', 'The remaining login you verify will become primary.'),
      );
    if (target.isCurrent)
      box.append(
        element(
          'p',
          'Removing your current login will require you to sign in again.',
        ),
      );
  } else
    box.append(
      element(
        'p',
        operation === 'set_primary'
          ? 'Verify your current login to change the primary method.'
          : 'Verify your current login first. Then verify the additional account. Each step requires fresh MFA.',
      ),
    );
  box.append(
    group(
      button('Start verification', () =>
        start(operation, target, proof?.input.value),
      ),
      button('Back', () => overview(), 'secondary'),
    ),
  );
}
async function start(operation, target, proofId) {
  const id = encodeURIComponent(target.id);
  const paths = {
    link: '/link',
    relink: '/' + id + '/relink',
    unlink: '/' + id + '/unlink-challenge',
    set_primary: '/' + id + '/primary-challenge',
  };
  const body =
    operation === 'link'
      ? { provider: target.provider }
      : operation === 'unlink'
        ? { proofIdentityId: proofId }
        : undefined;
  const result = await request(methods + paths[operation], 'POST', body);
  flow = {
    id: result.id,
    operation,
    target,
    proofId: proofId || active.find((item) => item.isCurrent).id,
  };
  verification(result);
}
function endpoint() {
  return challenges + encodeURIComponent(flow.id);
}
function checkBinding(result) {
  const { id, operation, target, proofId } = flow;
  if (
    !id ||
    result.id !== id ||
    result.operation !== operation ||
    result.proofIdentityId !== proofId ||
    result.targetIdentityId !== (target.id ?? null) ||
    (['link', 'relink'].includes(operation) &&
      result.requestedProvider !== target.provider)
  )
    throw new Error('Invalid challenge');
}
function verifyURL(value) {
  const url = new URL(value);
  if (
    url.origin !== settings.domain ||
    url.username ||
    url.password ||
    url.pathname !== '/authorize' ||
    url.searchParams.get('redirect_uri') !==
      settings.origin + '/auth/identity/callback' ||
    url.searchParams.get('prompt') !== 'login' ||
    url.searchParams.get('code_challenge_method') !== 'S256'
  )
    throw new Error('Invalid authorization destination');
  return url.href;
}
function cancelButton() {
  return button('Cancel change', cancel, 'secondary');
}
async function cancel() {
  await request(endpoint(), 'DELETE');
  await refresh('Change cancelled.');
}
function verification(result) {
  checkBinding(result);
  const link = element('a', 'Open verification');
  link.href = verifyURL(result.authorizationUrl);
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  const name = result.candidateStartedAt
    ? provider(result.requestedProvider)
    : describe(active.find((item) => item.id === flow.proofId));
  render('Complete MFA in the new tab, then return here. Keep this tab open.');
  card(
    'Verify · ' + name,
    element(
      'p',
      'This step expires at ' +
        new Date(result.expiresAt).toLocaleTimeString() +
        '.',
    ),
    group(link, button('Check status', poll, 'secondary'), cancelButton()),
  );
  link.onclick = () => link.remove();
  schedule();
}
function schedule() {
  timer = setTimeout(() => run(poll), 4000);
}
async function poll() {
  const result = await request(endpoint());
  checkBinding(result);
  if (result.status === 'consumed') return complete();
  if (['failed', 'expired', 'cancelled'].includes(result.status)) {
    return refresh(
      'Verification ' +
        result.status +
        '. Review your logins before starting again.',
    );
  }
  if (result.status === 'pending' || result.status === 'verifying') {
    status.textContent =
      'Waiting for verification. Return here after completing MFA.';
    schedule();
    return;
  }
  if (result.status !== 'verified') throw new Error('Unknown status');
  const two = ['link', 'relink'].includes(flow.operation);
  if (two && result.nextAction === 'verify_provider') {
    render('Your current login is verified.');
    card(
      'Verify ' + provider(result.requestedProvider),
      element(
        'p',
        flow.operation === 'relink'
          ? 'Use the exact login that was removed.'
          : 'Choose the account you want to connect.',
      ),
      group(
        button('Continue', async () =>
          verification(await request(endpoint() + '/verify-provider', 'POST')),
        ),
        cancelButton(),
      ),
    );
    return;
  }
  if (flow.operation === 'relink' && !result.nextAction) {
    flow.submitted = true;
    render('Restoration is processing. Do not repeat the request.');
    card('Checking status', button('Check status', poll, 'secondary'));
    schedule();
    return;
  }
  if (flow.submitted) {
    render(
      'Confirmation has no recorded result yet. Check again or cancel before starting over.',
    );
    card(
      'Check before continuing',
      group(button('Check status', poll), cancelButton()),
    );
    return;
  }
  if (two && (result.nextAction !== 'confirm' || !result.candidateHint))
    throw new Error('Incomplete proof');
  review(result);
}
function review(result) {
  const { operation, target, proofId } = flow;
  render('Verification complete. Confirm only if you requested this change.');
  const name = result.candidateHint
    ? provider(result.requestedProvider) + ' · ' + result.candidateHint
    : describe(target);
  const box = card(labels[operation] + ' · ' + name);
  if (operation === 'unlink') {
    box.append(
      element(
        'p',
        'Keep ' +
          describe(active.find((i) => i.id === proofId)) +
          '.' +
          (target.isPrimary ? ' This login will become primary.' : '') +
          (target.isCurrent ? ' You will need to sign in again.' : ''),
      ),
    );
  } else if (operation === 'set_primary')
    box.append(
      element('p', 'Your current primary login will remain connected.'),
    );
  else
    box.append(
      element(
        'p',
        'This login will have access to your account and existing legal records. Your primary login will stay the same.',
      ),
    );
  const submit = button(
    'Confirm ' + labels[operation].toLowerCase(),
    confirm,
    operation === 'unlink' ? 'danger' : '',
  );
  if (operation === 'relink') {
    const label = element('label');
    const check = element('input');
    check.type = 'checkbox';
    submit.disabled = true;
    check.onchange = () => {
      submit.disabled = !check.checked;
    };
    label.append(
      check,
      settings.sessionScope === 'target_firm'
        ? 'End all Target Firm sessions for this login. Other Auth0 applications and the provider session are unaffected.'
        : 'Sign this removed login out of all apps in this Auth0 tenant and revoke its refresh tokens. This may also sign it out if restoration fails.',
    );
    box.append(label);
  }
  box.append(group(submit, cancelButton()));
}
async function confirm() {
  const { operation, target, id } = flow;
  flow.submitted = true;
  render('Saving your change…');
  try {
    if (operation === 'link')
      await request(endpoint() + '/confirm', 'POST', { intent: 'link' });
    if (operation === 'relink')
      await request(endpoint() + '/confirm-relink', 'POST', {
        intent: 'relink',
        sessionScope: settings.sessionScope === 'target_firm' ? 'target_firm' : 'all_apps',
      });
    const path = methods + '/' + encodeURIComponent(target.id);
    if (operation === 'unlink') await request(path, 'DELETE', undefined, id);
    if (operation === 'set_primary')
      await request(path + '/set-primary', 'PATCH', undefined, id);
  } catch (error) {
    if (error.status && error.status < 500) throw error;
    // A lost response can follow a committed write. Never replay it.
    return poll();
  }
  await complete();
}
async function complete() {
  const { operation, target } = flow;
  flow = undefined;
  if (operation === 'unlink' && target.isCurrent)
    return signedOut('Current login removed. Sign in using a remaining login.');
  const messages = {
    link: 'Login connected. Test it in a separate session before relying on it.',
    relink:
      'Login restored. Wait at least six seconds, then start a new sign-in session. Keep your current login until that works.',
    unlink: 'Login removed.',
    set_primary: 'Primary login updated.',
  };
  await refresh(messages[operation]);
}
function recover(error) {
  if (!settings)
    return render('Login settings are unavailable. Contact support.');
  if (!token || error.status === 401 || (error.status === 403 && !flow))
    return signedOut(
      'Sign in again with an active login. If a change was interrupted, check your logins first. An open request may take ten minutes to expire.',
    );
  if (flow && error.status === 404) {
    flow = undefined;
    render(
      'The request is no longer available. Check your login list before starting again.',
    );
    content.append(button('Review logins', () => refresh()));
    return;
  }
  const messages = {
    403: 'Verification was denied or expired. Use an active login and complete fresh MFA.',
    409: 'A change is pending or this login is unavailable. Check your logins. An earlier request may take ten minutes to expire.',
    429: 'Too many attempts. Wait fifteen minutes before trying again.',
    503: 'The verification service is unavailable. Try again later or contact support.',
  };
  render(
    messages[error.status] ||
      'The request could not be verified. Check the current status before starting again.',
  );
  if (flow)
    content.append(
      group(
        button('Check status', poll),
        cancelButton(),
        button('Sign out', logout, 'secondary'),
      ),
    );
  else
    content.append(
      group(
        button('Review logins', () => refresh()),
        button('Sign out', logout, 'secondary'),
      ),
    );
}

window.addEventListener('pageshow', (event) => {
  if (event.persisted) location.reload();
});
async function init() {
  const config = await request(root + '/config');
  if (config.origin !== location.origin || location.protocol !== 'https:')
    throw new Error('Unexpected origin');
  settings = config;
  signedOut('Review how you sign in and manage access to your legal records.');
}
void run(init);
