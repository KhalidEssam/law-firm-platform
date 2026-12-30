// Private operator adapters. No connection defaults, HTTP routes or Management
// API credentials. Pass separate, restricted PostgreSQL clients for each job.
import { createHash } from 'node:crypto';

const issuer = 'https://target-firm-staging.eu.auth0.com/';
const validSubject = (value) =>
  typeof value === 'string' &&
  /^(auth0|google-oauth2)\|[^|\s]{1,255}$/.test(value);
export function reviewer(db, credential) {
  if (typeof credential !== 'string' || !/^tf1_[\w-]{43}$/.test(credential))
    throw new Error('Reviewer session required');
  const proof = createHash('sha256').update(credential).digest('hex');
  return {
    async queue() {
      return (
        await db.query('SELECT * FROM enrollment.review_queue($1)', [proof])
      ).rows;
    },
    async decide(subject, approved, reason) {
      if (
        !validSubject(subject) ||
        typeof approved !== 'boolean' ||
        !(
          approved
            ? ['verified']
            : ['identity_mismatch', 'incomplete', 'policy']
        ).includes(reason)
      )
        throw new Error('Invalid review decision');
      const result = await db.query(
        'SELECT enrollment.review($1,$2,$3,$4) AS accepted',
        [subject, approved, reason, proof],
      );
      return result.rows[0]?.accepted === true;
    },
  };
}

// Read back each provider subject independently. An outage or an ambiguous
// response leaves the work item pending for an explicit subsequent run.
export async function reconcile(db, readGrants) {
  const { rows } = await db.query(
    'SELECT subject FROM enrollment.outstanding ORDER BY subject LIMIT 50',
  );
  let completed = 0;
  for (const { subject } of rows) {
    if (!validSubject(subject)) continue;
    let observed;
    try {
      observed = await readGrants({
        issuer,
        subject,
        signal: AbortSignal.timeout(5000),
      });
    } catch {
      continue;
    }
    if (observed?.issuer !== issuer || observed?.subject !== subject) continue;
    const roles = observed.roles;
    const baseline =
      Array.isArray(roles) && roles.length === 1 && roles[0] === 'user';
    const result = await db.query(
      'SELECT enrollment.confirm_grants($1,$2,$3::text[]) AS reconciled',
      [subject, issuer, baseline ? ['user'] : []],
    );
    if (result.rows[0]?.reconciled === true) completed++;
  }
  return { completed, pending: rows.length - completed };
}
