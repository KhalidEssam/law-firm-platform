// Offline evaluation of a bounded Caddy log window, aggregate database health
// and non-secret certificate inventory. No raw record leaves this function.
export function alerts(lines, health, expires, now = Date.now()) {
  const alarms = new Set();
  const counts = { denied: 0, limited: 0, serverErrors: 0, requests: 0 };
  for (const line of lines) {
    const start = line.indexOf('{');
    if (start === -1) continue;
    let record;
    try {
      record = JSON.parse(line.slice(start));
    } catch {
      continue;
    }
    if (
      !record?.logger?.startsWith?.('http.log.access') ||
      !Number.isInteger(record.status)
    )
      continue;
    counts.requests++;
    if ([401, 403].includes(record.status)) counts.denied++;
    if (record.status === 429) counts.limited++;
    if (record.status >= 500) counts.serverErrors++;
  }
  if (!counts.requests) alarms.add('missing_gateway_data');
  if (counts.denied >= 10) alarms.add('authentication_failures');
  if (counts.limited) alarms.add('rate_limit');
  if (counts.serverErrors) alarms.add('upstream_failure');
  const days = (Date.parse(expires) - now) / 86400000;
  if (!Number.isFinite(days) || days <= 7) alarms.add('certificate_critical');
  else if (days <= 30) alarms.add('certificate_expiring');
  if (
    !health ||
    typeof health.stopped !== 'boolean' ||
    ![
      'awaiting_grants',
      'mismatches',
      'delivery_errors',
      'throttled',
      'expired',
    ].every((key) => Number.isSafeInteger(health[key]) && health[key] >= 0)
  )
    alarms.add('missing_database_data');
  else {
    if (health.stopped) alarms.add('emergency_stop');
    if (health.delivery_errors) alarms.add('delivery_failure');
    if (health.throttled) alarms.add('rate_limit');
    if (health.mismatches) alarms.add('role_mismatch');
    if (health.awaiting_grants) alarms.add('pending_grants');
    if (health.expired) alarms.add('cleanup_due');
  }
  return { counts, alerts: [...alarms] };
}
