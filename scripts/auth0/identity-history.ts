import { providerForSubject as provider } from '../../src/core/application/auth/identity-provider';
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { Client } from 'pg';
import type { AuthProvider, IdentityReviewState } from '@prisma/client';

type Link = {
  issuer: string;
  id: string;
  provider: AuthProvider;
  subject: string;
  primary: boolean;
  removed: boolean;
  state: IdentityReviewState;
  linkedAt: string | null;
  updatedAt: string;
};
type Account = {
  id: string;
  status: string;
  deleted: boolean;
  legacy: string | null;
  legacyIssuer: string | null;
  roles: string[];
  links: Link[];
  updatedAt: string;
};
type Decision = {
  userId: string;
  revision: string;
  action: 'approve' | 'hold' | 'recover' | 'allow-relink';
  identityId?: string;
  replacementId?: string;
  issuer: string;
  reviewer: string;
  approver: string;
  ticket: string;
  verifiedSubject?: string;
  ownershipVerified?: boolean;
  sessionsRevoked?: boolean;
};

class ReviewError extends Error {}
function ensure(ok: unknown, message: string): asserts ok {
  if (!ok) throw new ReviewError(message);
}

// Read exact subjects inside the process only. Output contains local identifiers
// and a snapshot digest, never raw subjects, profile fields or contact addresses.
async function snapshot(db: Client, userId?: string) {
  const {
    rows: [schema],
  } = await db.query<{ links: boolean; cutover: boolean }>(`
    SELECT to_regclass('"UserIdentity"') IS NOT NULL AS links,
           to_regclass('"LegacyIdentityReservation"') IS NOT NULL AS cutover`);
  const links = schema.links
    ? `(SELECT coalesce(jsonb_agg(jsonb_build_object(
      'id',i.id,'issuer',coalesce(to_jsonb(i)->>'issuer',''),'subject',i."providerUserId",'provider',i.provider,
      'state',coalesce(to_jsonb(i)->>'reviewState','historical'),
      'primary',i."isPrimary",'removed',i."deletedAt" IS NOT NULL,
      'linkedAt',to_jsonb(i)->>'linkedAt','updatedAt',i."updatedAt"
    ) ORDER BY i.id),'[]') FROM "UserIdentity" i WHERE i."userId"=u.id)`
    : "'[]'::jsonb";
  const legacy = schema.cutover
    ? '(SELECT subject FROM "LegacyIdentityReservation" WHERE "userId"=u.id)'
    : 'u."auth0Id"';
  const legacyIssuer = schema.cutover
    ? `(SELECT to_jsonb(r)->>'issuer' FROM "LegacyIdentityReservation" r WHERE r."userId"=u.id)`
    : 'NULL';
  const result = await db.query<Account>(
    `SELECT u.id,u."profileStatus" AS status,
    u."updatedAt",u."deletedAt" IS NOT NULL AS deleted,${legacy} AS legacy, ${legacyIssuer} AS "legacyIssuer",
    ARRAY(SELECT r.name FROM "UserRole" ur JOIN "Role" r ON r.id=ur."roleId"
       WHERE ur."userId"=u.id AND ur."deletedAt" IS NULL AND r."deletedAt" IS NULL ORDER BY r.name) AS roles,
    ${links} AS links FROM "User" u WHERE ($1::text IS NULL OR u.id=$1) ORDER BY u.id`,
    [userId ?? null],
  );
  return { cutover: schema.cutover, accounts: result.rows };
}
function revision(account: Account, issuer: string) {
  return createHash('sha256')
    .update(JSON.stringify([issuer, account]))
    .digest('hex');
}
function validateIssuer(issuer: string) {
  ensure(
    URL.canParse(issuer) &&
      issuer.startsWith('https://') &&
      new URL(issuer).origin + '/' === issuer,
    'Supply the exact HTTPS issuer including its trailing slash',
  );
}

export async function inventory(db: Client, issuer: string) {
  validateIssuer(issuer);
  await db.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  try {
    const snapshotData = await snapshot(db);
    const { cutover } = snapshotData;
    // Unattributed historical rows still block reuse in every tenant.
    const accounts = snapshotData.accounts.filter(
      (a) =>
        (!a.legacyIssuer || a.legacyIssuer === issuer) &&
        (!a.links.length ||
          a.links.some((i) => !i.issuer || i.issuer === issuer)),
    );
    const owners = new Map<string, string>();
    const collisions = new Set<string>();
    const subjects = new Set<string>();
    for (const a of accounts) {
      const claims = a.links.map((i) => i.subject);
      for (const value of claims) {
        if (subjects.has(value)) collisions.add(value);
        subjects.add(value);
      }
      if (a.legacy !== null) claims.push(a.legacy);
      for (const value of claims) {
        if (owners.has(value) && owners.get(value) !== a.id)
          collisions.add(value);
        owners.set(value, a.id);
      }
    }
    const details = accounts.map((a) => {
      const active = a.links.filter((i) => !i.removed);
      const historical = a.links.some((i) => i.state === 'historical');
      const flags: string[] = [];
      const primary = active.filter((i) => i.primary);
      const available = !a.deleted && ['active', 'pending'].includes(a.status);
      if (!available) flags.push('disabled');
      if (a.roles.some((r) => r !== 'user')) flags.push('additional_roles');
      if (!a.roles.includes('user')) flags.push('no_user_grant');
      if (!a.links.length)
        flags.push(a.legacy === null ? 'unlinked' : 'legacy_only');
      else if (!active.length) flags.push('no_active_login');
      if (active.length > 1) flags.push('multiple_logins');
      if (a.links.some((i) => i.removed)) flags.push('removed');
      if (a.links.some((i) => i.state === 'held')) flags.push('held');
      if (historical) flags.push('unreviewed');
      if (
        a.legacy !== null &&
        a.legacy !== primary[0]?.subject &&
        a.links.length
      )
        flags.push('legacy_mismatch');
      if (
        a.legacy !== null &&
        a.links.some((i) => i.subject === a.legacy && i.removed)
      )
        flags.push('legacy_revoked');
      if (
        (active.length && primary.length !== 1) ||
        a.links.some((i) => i.removed && i.primary)
      )
        flags.push('invalid_primary');
      if (
        a.links.some((i) => collisions.has(i.subject)) ||
        (a.legacy !== null && collisions.has(a.legacy))
      )
        flags.push('conflict');
      if (
        (a.legacy !== null && !provider(a.legacy)) ||
        a.links.some((i) => provider(i.subject) !== i.provider)
      )
        flags.push('invalid_subject');
      const blocked =
        flags.includes('conflict') ||
        flags.includes('invalid_primary') ||
        (available &&
          (historical ||
            flags.includes('legacy_only') ||
            flags.includes('no_active_login') ||
            active.some((i) => provider(i.subject) !== i.provider) ||
            (active.some((i) => i.state === 'reviewed') &&
              !a.roles.includes('user'))));
      return {
        userId: a.id,
        revision: revision(a, issuer),
        flags,
        blocked,
        identities: a.links.map(
          ({ id, provider, primary, state, removed }) => ({
            id,
            provider,
            primary,
            state,
            removed,
          }),
        ),
      };
    });
    const counts: Record<string, number> = {};
    for (const item of details)
      for (const flag of item.flags) counts[flag] = (counts[flag] ?? 0) + 1;
    return {
      cutover,
      total: details.length,
      blocked: details.filter((d) => d.blocked).length,
      counts,
      details,
    };
  } finally {
    await db.query('ROLLBACK');
  }
}

function validateDecision(a: Account, d: Decision) {
  const active = a.links.filter((i) => !i.removed);
  const target = a.links.find((i) => i.id === d.identityId);
  ensure(
    !a.deleted && a.status === 'active',
    'Only active accounts are eligible for manual changes',
  );
  ensure(
    !active.length || active.filter((i) => i.primary).length === 1,
    'Resolve primary conflicts first',
  );
  const subject = d.action === 'recover' ? a.legacy : target?.subject;
  ensure(subject, 'Unknown or missing subject');
  if (d.action === 'recover') {
    ensure(
      !a.links.length && !d.identityId,
      'Recovery requires a legacy-only account with no identity history',
    );
  } else {
    ensure(target, 'Unknown identity');
    if (d.action === 'hold') {
      ensure(
        ['historical', 'reviewed'].includes(target.state),
        'Only historical or reviewed methods can be held',
      );
      if (target.primary) {
        ensure(
          active.some(
            (i) =>
              i.id === d.replacementId &&
              i.id !== target.id &&
              ['current', 'reviewed'].includes(i.state),
          ),
          'A held primary requires an explicitly selected trusted survivor',
        );
      } else ensure(!d.replacementId, 'Unexpected replacement');
      return { subject, target };
    }
    if (d.action === 'approve')
      ensure(
        target.state === 'historical' && !target.removed,
        'Only an active historical method may be approved',
      );
    else
      ensure(
        d.action === 'allow-relink' &&
          target.removed &&
          ['historical', 'held'].includes(target.state),
        'Only a removed historical method may be released for fresh relinking',
      );
  }
  const type = provider(subject);
  ensure(
    type && (!target || target.provider === type),
    'Invalid or unsupported subject',
  );
  ensure(
    !d.replacementId &&
      d.ownershipVerified === true &&
      d.verifiedSubject === subject,
    'Exact independent subject and account verification required',
  );
  ensure(a.roles.includes('user'), 'Active local user grant required');
  if (d.action !== 'allow-relink')
    ensure(
      d.sessionsRevoked === true,
      'Confirm prior session and refresh-token revocation',
    );
  return { subject, target, type };
}

export async function review(
  db: Client,
  issuer: string,
  d: Decision,
  apply = false,
) {
  validateIssuer(issuer);
  const identifier = (v: unknown) =>
    typeof v === 'string' && /^[a-zA-Z0-9._-]{1,100}$/.test(v);
  ensure(
    d &&
      d.issuer === issuer &&
      identifier(d.userId) &&
      identifier(d.ticket) &&
      identifier(d.reviewer) &&
      identifier(d.approver) &&
      d.reviewer.toLowerCase() !== d.approver.toLowerCase() &&
      ['recover', 'approve', 'hold', 'allow-relink'].includes(d.action),
    'A matching issuer, account, decision, ticket and distinct review references are required',
  );
  await db.query(
    apply
      ? 'BEGIN ISOLATION LEVEL SERIALIZABLE'
      : 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY',
  );
  try {
    await db.query("SET LOCAL lock_timeout='5s'");
    if (apply)
      await db.query('SELECT id FROM "User" WHERE id=$1 FOR UPDATE', [
        d.userId,
      ]);
    const {
      accounts: [a],
      cutover,
    } = await snapshot(db, d.userId);
    ensure(
      cutover && a && d.revision === revision(a, issuer),
      'Migration missing or snapshot stale. Inventory again',
    );
    ensure(
      a.links.every((link) => !link.issuer || link.issuer === issuer),
      'Account belongs to another issuer',
    );
    const { subject, target, type } = validateDecision(a, d);
    const busy = await db.query(
      `SELECT 1 FROM "IdentityChallenge" WHERE "userId"=$1
      AND status IN ('pending','verifying','verified') AND "expiresAt">timezone('UTC',clock_timestamp())`,
      [a.id],
    );
    ensure(!busy.rowCount, 'Finish or expire open identity challenges first');
    if (d.action !== 'hold') {
      const conflicts = await db.query(
        `SELECT 1 FROM "LegacyIdentityReservation" WHERE subject=$1 AND issuer IN ('',$3) AND "userId"<>$2
        UNION ALL SELECT 1 FROM "UserIdentity" WHERE "providerUserId"=$1 AND issuer IN ('',$3) AND "userId"<>$2`,
        [subject, a.id, issuer],
      );
      ensure(!conflicts.rowCount, 'Subject has conflicting ownership');
    }
    ensure(
      !a.legacyIssuer || a.legacyIssuer === issuer,
      'Reserved by another issuer',
    );
    const summary = { userId: a.id, action: d.action, applied: apply };
    if (!apply) {
      await db.query('ROLLBACK');
      return summary;
    }
    if (d.action !== 'hold')
      await db.query(
        `UPDATE "LegacyIdentityReservation" SET issuer=$1 WHERE "userId"=$2 AND subject=$3 AND issuer=''`,
        [issuer, a.id, subject],
      );
    const id = target?.id ?? randomUUID();
    // Prisma timestamps are UTC without a time zone. Avoid pg converting a Date to the operator host’s local time.
    const now = (
      await db.query<{ at: Date }>('SELECT clock_timestamp() AS at')
    ).rows[0].at.toISOString();
    if (d.action === 'recover') {
      await db.query(
        `INSERT INTO "UserIdentity"
        (issuer,id,"userId",provider,"providerUserId","isPrimary","reviewState","linkedAt","restoredAt","updatedAt")
        VALUES ($6,$1,$2,$3,$4,true,'reviewed',$5,$5,$5)`,
        [id, a.id, type, subject, now, issuer],
      );
    } else {
      const assignments = {
        hold: `"reviewState"='held',"deletedAt"=coalesce("deletedAt",$3),"isPrimary"=false`,
        approve: `"reviewState"='reviewed',"linkedAt"=$3,"restoredAt"=$3`,
        'allow-relink': `"reviewState"='reviewed'`,
      };
      const changed = await db.query(
        `UPDATE "UserIdentity" SET ${assignments[d.action]},"updatedAt"=$3${d.action === 'hold' ? '' : ',issuer=$4'}
        WHERE id=$1 AND "userId"=$2`,
        d.action === 'hold' ? [id, a.id, now] : [id, a.id, now, issuer],
      );
      ensure(changed.rowCount === 1, 'Identity changed');
      if (d.action === 'hold' && target?.primary) {
        const promoted = await db.query(
          `UPDATE "UserIdentity" SET "isPrimary"=true,"updatedAt"=$3
          WHERE id=$1 AND "userId"=$2 AND "deletedAt" IS NULL AND "reviewState" IN ('current','reviewed')`,
          [d.replacementId, a.id, now],
        );
        ensure(promoted.rowCount === 1, 'Survivor unavailable');
      }
    }
    const evidence = {
      ticket: d.ticket,
      reviewer: d.reviewer,
      approver: d.approver,
      issuer,
      revision: d.revision,
      previous: target?.state ?? 'legacy_only',
      wasPrimary: target?.primary ?? false,
      replacementId: d.replacementId,
      ownershipVerified: d.ownershipVerified === true,
      sessionsRevoked: d.sessionsRevoked === true,
    };
    await db.query(
      `INSERT INTO "AuditLog" (id,"userId",action,"entityId",details)
      VALUES ($1,$2,$3,$4,$5)`,
      [
        randomUUID(),
        a.id,
        'IDENTITY_REVIEW_' + d.action.toUpperCase().replace('-', '_'),
        id,
        evidence,
      ],
    );
    const descriptions = {
      hold: 'A login method was disabled during account review.',
      approve: 'A login method was verified. Start a new sign-in session.',
      recover: 'A login method was restored after account recovery.',
      'allow-relink':
        'A removed login can now be verified again. It remains disconnected.',
    };
    await db.query(
      `INSERT INTO "Notification" (id,"userId",type,title,message) VALUES ($1,$2,'IDENTITY_REVIEW',$3,$4)`,
      [
        randomUUID(),
        a.id,
        'Account security review',
        descriptions[d.action] + ' Contact support if this was unexpected.',
      ],
    );
    if (d.action === 'recover')
      await db.query(
        `INSERT INTO "IdentityLinkNotice" (id,"identityId",recipient,restored)
      SELECT $1,$2,email,true FROM "User" WHERE id=$3 AND "emailVerified"`,
        [randomUUID(), id, a.id],
      );
    await db.query('COMMIT');
    return summary;
  } catch (error) {
    await db.query('ROLLBACK');
    throw error;
  }
}

async function main() {
  const [mode = 'report', file, ...extra] = process.argv.slice(2);
  const write = ['plan', 'apply'].includes(mode);
  ensure(
    !extra.length &&
      (write ? !!file : !file && ['report', 'details', 'check'].includes(mode)),
    'Expected report, details, check, plan <case.json> or apply <case.json>',
  );
  const connectionString = process.env.IDENTITY_REVIEW_DATABASE_URL;
  const issuer = process.env.IDENTITY_REVIEW_ISSUER;
  ensure(
    connectionString && issuer,
    'Set IDENTITY_REVIEW_DATABASE_URL and IDENTITY_REVIEW_ISSUER explicitly',
  );
  const db = new Client({
    connectionString,
    connectionTimeoutMillis: 10000,
    application_name: 'identity-review',
  });
  await db.connect();
  try {
    if (write) {
      const decision = JSON.parse(readFileSync(file, 'utf8')) as Decision;
      console.log(
        JSON.stringify(await review(db, issuer, decision, mode === 'apply')),
      );
    } else {
      const { details, ...report } = await inventory(db, issuer);
      console.log(
        JSON.stringify(
          mode === 'details' ? { ...report, details } : report,
          null,
          2,
        ),
      );
      if (mode === 'check' && (!report.cutover || report.blocked))
        process.exitCode = 2;
    }
  } finally {
    await db.end();
  }
}
if (require.main === module)
  void main().catch((error: unknown) => {
    console.error(
      error instanceof ReviewError
        ? error.message
        : 'Review failed. Check the schema, case and database permissions. Inventory again before retrying.',
    );
    process.exitCode = 1;
  });
