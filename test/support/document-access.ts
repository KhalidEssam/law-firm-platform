import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { RequestMethod } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { DocumentController } from '../../src/interface/http/document.controller';
import { LocalGrants } from '../../src/auth/decorators/local-grants.decorator';
import type { Checks } from './ownership-assertions';

const root = '/documents',
  admin = 'documentAdmin';
const privateObject = {
  storageProvider: 'cloudinary',
  deliveryState: 'private',
  resourceType: 'raw',
  deliveryMode: 'authenticated',
  storageVersion: '1',
  fileSize: 7,
};
function safe(data: unknown) {
  assert.doesNotMatch(
    JSON.stringify(data),
    /fileUrl|https?:|objectKey|storageVersion|publicId|storageProvider|verificationNotes|uploadedBy|deliveryMode|description/,
  );
}
const file = {
  fileName: 'private.pdf',
  fileUrl: 'https://files.invalid/private',
  fileType: 'application/pdf',
  fileSize: 111,
};
function routes() {
  assert.equal(Reflect.getMetadata(LocalGrants.KEY, DocumentController), true);
  const output: string[] = [];
  const proto = DocumentController.prototype;
  for (const key of Object.getOwnPropertyNames(proto)) {
    const handler = proto[key],
      method = Reflect.getMetadata(METHOD_METADATA, handler);
    if (method === undefined) continue;
    const path = Reflect.getMetadata(PATH_METADATA, handler);
    output.push(
      RequestMethod[method] + ' ' + root + (path === '/' ? '' : '/' + path),
    );
  }
  assert.equal(new Set(output).size, 16);
  return output;
}

async function parents(c: Checks) {
  const { db, ids, post, remove, put } = c;
  const subject = 'Private contract review',
    description =
      'Detailed background for a private contract dispute and the remedy sought.';
  const consultation = await post('owner', '/consultation-requests', {
    consultationType: 'legal_advice',
    subject,
    description,
  });
  const opinion = await post('owner', '/legal-opinion-requests', {
    opinionType: 'legal_analysis',
    subject,
    legalQuestion: 'Which contract terms apply to these proposed changes?',
    backgroundContext: description.repeat(3),
    relevantFacts: description.repeat(3),
    jurisdiction: { country: 'Saudi Arabia' },
  });
  const litigation = await post('owner', '/litigation-cases', {
    caseType: 'civil',
    title: subject,
    description,
    caseDetails: {
      courtFileNumber: 'private',
      plaintiff: { name: 'Client', type: 'individual' },
    },
  });
  const { ticket } = await post('owner', '/support-tickets', {
    subject,
    description,
    category: 'billing',
  });
  for (const [key, id, fields] of [
    ['consultationId', consultation.id, { consultationId: consultation.id }],
    [
      'legalOpinionId',
      opinion.id,
      { legalOpinionId: opinion.id, opinionAudience: 'evidence' },
    ],
    [
      'litigationCaseId',
      litigation.id,
      { litigationCaseId: litigation.id, litigationAudience: 'evidence' },
    ],
    [
      'supportTicketId',
      ticket.id,
      { supportTicketId: ticket.id, ticketAudience: 'evidence' },
    ],
  ] as const) {
    const doc = await db.document.create({
      data: {
        ...file,
        ...privateObject,
        objectKey: randomUUID(),
        uploadedBy: ids.owner,
        ...fields,
      },
    });
    const path = root + '/' + doc.id,
      query = '?' + key + '=' + id;
    safe(await c.get('owner', path + query));
    await c.get('other', path + '/download' + query, 404);
    const { signedUrl } = await c.get('owner', path + '/signed-url' + query);
    await c.get('owner', signedUrl);
    await c.get('owner', path + '/download' + query);
    await c.get('owner', path + '/download', 404);
    const beforeDelete = await c.get('owner', path + '/signed-url' + query);
    await remove('owner', path, 404);
    await remove('owner', path + query, 403);
    await remove('admin', path + query + '&hardDelete=true', 400);
    await remove('admin', path + '?' + key + '=' + randomUUID(), 404);
    await remove('admin', path + query);
    assert.ok(
      (await db.document.findUniqueOrThrow({ where: { id: doc.id } }))
        .deletedAt,
    );
    await c.get('owner', beforeDelete.signedUrl, 404);
    await put('admin', path + '/restore', {}, 404);
    await put('admin', path + '/restore' + query);
    await c.get('owner', beforeDelete.signedUrl, 404);
    assert.equal(
      (await db.document.findUniqueOrThrow({ where: { id: doc.id } }))
        .deletedAt,
      null,
    );
  }
}

export async function documentAccess(c: Checks) {
  const { db, h, ids, tokens, get, remove, put, unchanged } = c;
  const paths = routes();
  const start = h.matches.length;
  for (const key of paths) {
    const [method, template] = key.split(' ');
    await c.http(
      'anonymous',
      method.toLowerCase() as 'get' | 'post' | 'put' | 'delete',
      template.replace(/:\w+/g, randomUUID()),
      undefined,
      401,
    );
  }
  // Verification remains a fixture-only capability pending DOC-02 and DOC-03.
  const verify = await db.permission.create({
    data: { id: -5100, name: 'documents:verify' },
  });
  await db.rolePermission.create({
    data: { roleId: c.roleId('admin'), permissionId: verify.id },
  });
  tokens.verifier = h.sign(
    c.subjects[admin],
    ['user', 'admin'],
    ['documents:verify'],
  );
  const service = (manager: string | null) =>
    db.serviceRequest.create({
      data: {
        subscriberId: ids.owner,
        assignedProviderId: ids.provider,
        requestNumber: randomUUID(),
        serviceType: 'civil',
        description: 'Private service request',
        documentManagerId: manager,
      },
    });
  const a = await service(ids[admin]),
    b = await service(ids.admin);
  const upload = async (suffix = '') => {
    const response = await request(h.app.getHttpServer())
      .post(root + '/upload' + suffix)
      .set('Authorization', tokens.owner)
      .field('reviewRequested', suffix ? 'false' : 'true')
      .attach('file', Buffer.from('fixture'), 'private.pdf');
    assert.equal(response.status, 201, JSON.stringify(response.body));
    safe(response.body);
    assert.equal(response.body.canDownload, true);
    return response.body.id as string;
  };
  const standalone = await upload(),
    evidence = await upload('/service_request/' + a.id);
  const path = root + '/' + standalone,
    attached = root + '/' + evidence,
    scope = '?serviceRequestId=' + a.id;
  const batch = root + '/request/service_request/' + a.id;
  const fresh = (id: string) =>
    db.document.findUniqueOrThrow({ where: { id } });
  const newFile = (serviceRequestId: string) =>
    db.document.create({
      data: {
        ...file,
        uploadedBy: ids.owner,
        serviceRequestId,
        serviceAudience: 'evidence',
      },
    });
  const sibling = await newFile(a.id),
    foreign = await newFile(b.id);
  await get(admin, root + '/storage/status');
  await get('owner', root);
  await get('owner', path);
  await deliveryChecks(c, standalone, evidence, a.id, b.id);
  await get('owner', root + '/' + ids.owner + '/statistics');
  await get(admin, root + '/pending-verification', 403);
  await get('verifier', root + '/pending-verification');
  await request(h.app.getHttpServer())
    .get(path + '/download')
    .set('Authorization', tokens.owner)
    .expect(200);
  assert.equal((await get('owner', batch)).data.length, 2);
  await put('verifier', path + '/verify');
  assert.equal((await fresh(standalone)).isVerified, true);
  assert.equal(
    (
      await get(
        'owner',
        root + '?verificationStatus=verified&searchTerm=private',
      )
    ).total,
    1,
  );
  await put('verifier', path + '/reject', { reason: 'Resubmit' });
  assert.equal((await fresh(standalone)).isVerified, false);
  assert.equal(
    (
      await get(
        'owner',
        root + '?verificationStatus=rejected&searchTerm=private',
      )
    ).total,
    1,
  );
  assert.equal(
    (await get('verifier', root + '/pending-verification')).total,
    0,
  );
  assert.equal(
    (
      await put('verifier', root + '/verify/bulk', {
        documentIds: [standalone],
      })
    ).verified,
    1,
  );
  await unchanged(async () => {
    await remove('noGrants', path, 403);
    await put('noGrants', path + '/restore', {}, 403);
    await remove('other', path, 404);
    await remove('owner', path + '?hardDelete=true', 400);
    await remove('owner', path + '?hardDelete=false', 400);
    await remove('owner', root + '/invalid', 400);
    await remove('owner', attached, 404);
    await remove('owner', attached + scope, 403);
    await remove('provider', attached + scope, 403);
    await remove('admin', attached + scope, 404);
    await remove(admin, attached + '?serviceRequestId=' + b.id, 404);
    await remove(admin, attached + scope + '&supportTicketId=' + b.id, 400);
    await remove(admin, attached + scope + '&serviceRequestId=' + a.id, 400);
    await remove(admin, attached + '?serviceRequestId=', 400);
    await remove(admin, attached + scope + '&hardDelete=true', 400);
    await remove(admin, root + '/request/unknown/' + a.id, 400);
    await remove(admin, root + '/request/service_request/%20', 400);
    await remove(admin, root + '/request/service_request/', 404);
    for (const type of [
      'consultation',
      'legal_opinion',
      'litigation_case',
      'support_ticket',
    ])
      await remove(admin, root + '/request/' + type + '/' + a.id, 403);
    await remove(admin, batch + '?hardDelete=true', 400);
    await remove('owner', batch, 403);
    await remove('admin', batch, 404);
    await remove(admin, root + '/request/service_request/' + randomUUID(), 404);
    await put('owner', path + '/restore', {}, 404);
    await c.http(admin, 'delete', batch, { hardDelete: true }, 400);
  });
  const stale = await get('owner', path + '/signed-url');
  await remove('owner', path);
  await get('owner', stale.signedUrl, 404);
  assert.ok((await fresh(standalone)).deletedAt);
  await remove('owner', path, 404);
  await get('owner', path, 404);
  await get('owner', path + '/signed-url', 404);
  await put('verifier', path + '/verify', {}, 404);
  await put('other', path + '/restore', {}, 404);
  await put('owner', path + '/restore');
  await get('owner', stale.signedUrl, 404);
  assert.equal((await fresh(standalone)).deletedAt, null);
  await get('owner', path);
  await remove(admin, attached + scope);
  await put('admin', attached + '/restore' + scope, {}, 404);
  await put(admin, attached + '/restore' + scope);
  assert.equal((await fresh(evidence)).deletedAt, null);
  const grant = {
    roleId: c.roleId('admin'),
    permission: { name: 'documents:delete-bulk' },
  };
  assert.equal(
    (
      await db.rolePermission.updateMany({
        where: grant,
        data: { deletedAt: new Date() },
      })
    ).count,
    1,
  );
  await remove(admin, batch, 403);
  await db.rolePermission.updateMany({
    where: grant,
    data: { deletedAt: null },
  });
  assert.deepEqual(await remove(admin, batch), { deleted: 2 });
  assert.deepEqual(await remove(admin, batch), { deleted: 0 });
  assert.ok((await fresh(evidence)).deletedAt);
  assert.ok((await fresh(sibling.id)).deletedAt);
  assert.equal((await fresh(foreign.id)).deletedAt, null);
  assert.equal((await fresh(standalone)).deletedAt, null);
  const audit = await db.auditLog.findMany({
    where: {
      action: 'document.bulk_deleted',
      entityId: { in: [evidence, sibling.id] },
    },
  });
  assert.equal(audit.length, 2);
  assert.ok(audit.every((row) => row.userId === ids[admin]));
  assert.ok(!JSON.stringify(audit).includes('private'));
  assert.deepEqual(audit[0].details, audit[1].details);
  const update = (data: {
    deletedAt?: Date | null;
    documentManagerId?: string | null;
  }) => db.serviceRequest.update({ where: { id: a.id }, data });
  await update({ deletedAt: new Date() });
  await unchanged(async () => {
    await put(admin, attached + '/restore' + scope, {}, 404);
    await remove(admin, batch, 404);
  });
  await update({ deletedAt: null, documentManagerId: null });
  await put(admin, attached + '/restore' + scope, {}, 404);
  await db.serviceRequest.update({
    where: { id: a.id },
    data: { documentManagerId: ids[admin], status: 'closed' },
  });
  await put(admin, attached + '/restore' + scope, {}, 404);
  await db.serviceRequest.update({
    where: { id: a.id },
    data: { assignedProviderId: ids[admin], status: 'assigned' },
  });
  await remove(admin, batch, 404);
  await db.serviceRequest.update({
    where: { id: a.id },
    data: { assignedProviderId: ids.provider },
  });
  await put(admin, attached + '/restore' + scope);
  await parents(c);
  const constraints = await db.$queryRaw<
    { n: number }[]
  >`SELECT count(*)::int AS n FROM pg_constraint WHERE conrelid='"Document"'::regclass AND contype='f' AND confdeltype='r' AND conname IN ('Document_serviceRequestId_fkey','Document_consultationId_fkey','Document_legalOpinionId_fkey','Document_litigationCaseId_fkey','Document_supportTicketId_fkey')`;
  assert.equal(constraints[0].n, 5);
  if (!process.argv.includes('--local-rollback')) {
    const link = await get('owner', path + '/signed-url');
    const redeem = () =>
      request(h.app.getHttpServer())
        .get(link.signedUrl)
        .set('Authorization', tokens.owner);
    const downloads = await Promise.all([redeem(), redeem()]);
    assert.deepEqual(downloads.map((r) => r.status).sort(), [200, 404]);

    const alreadyLinked = await db.document.findFirstOrThrow({
      where: { consultationId: { not: null } },
    });
    await assert.rejects(
      db.document.update({
        where: { id: alreadyLinked.id },
        data: { serviceRequestId: a.id },
      }),
      /Document_single_parent|constraint/i,
    );
    assert.equal((await fresh(alreadyLinked.id)).serviceRequestId, null);
    await assert.rejects(db.serviceRequest.delete({ where: { id: a.id } }), {
      code: 'P2003',
    });
    await db.$executeRawUnsafe(
      `ALTER TABLE "AuditLog" ADD CONSTRAINT "reject_document" CHECK (action <> 'document.bulk_deleted') NOT VALID`,
    );
    try {
      await newFile(a.id);
      await unchanged(async () => {
        await remove(admin, batch, 500);
      });
    } finally {
      await db.$executeRawUnsafe(
        'ALTER TABLE "AuditLog" DROP CONSTRAINT "reject_document"',
      );
    }
    const send = () =>
      request(h.app.getHttpServer())
        .delete(attached + scope)
        .set('Authorization', tokens[admin]);
    const responses = await Promise.all([send(), send()]);
    const statuses = responses.map((r) => r.status).sort();
    assert.equal(statuses[0], 204);
    assert.ok([404, 409].includes(statuses[1]), JSON.stringify(statuses));
    const restore = () =>
      request(h.app.getHttpServer())
        .put(attached + '/restore' + scope)
        .set('Authorization', tokens[admin]);
    const race = await Promise.all([restore(), send()]);
    assert.ok(
      [200, 409].includes(race[0].status) &&
        [204, 404, 409].includes(race[1].status),
    );
    assert.equal(
      !!(await fresh(evidence)).deletedAt,
      race[0].status !== 200 || race[1].status === 204,
    );
  }
  assert.equal(h.effects.filter((e) => e.name === 'storage-delete').length, 0);
  const requests = h.matches.slice(start);
  const passed = new Set(
    requests
      .filter((m) => m.status >= 200 && m.status < 300)
      .map((m) => m.route),
  );
  assert.deepEqual(
    paths.filter((path) => !passed.has(path)),
    [],
  );
  console.log('DOC-01/02: 16/16 document routes, requests:', requests.length);
}

async function deliveryChecks(
  c: Checks,
  id: string,
  evidence: string,
  parent: string,
  other: string,
) {
  const { get, put, db, h, ids, tokens } = c;
  const path = root + '/' + id,
    issue = path + '/signed-url',
    download = path + '/download',
    service = root + '/' + evidence,
    scope = '?serviceRequestId=' + parent;
  const opens = () => h.effects.filter((e) => e.name === 'open-private').length;
  const before = opens();
  safe(await get('owner', path));
  safe(await get('owner', root + '?searchTerm=private&limit=1&offset=0'));
  await get('owner', root + '?limit=-1', 400);
  await get('owner', root + '?limit=1x', 400);
  await get('owner', root + '?offset[]=1', 400);
  await get('other', root + '/' + ids.owner + '/statistics', 404);
  await get('admin', root + '/' + ids.owner + '/statistics', 404);
  await get('other', path, 404);
  await get('other', download, 404);
  await get('owner', download + '?preview=true', 403);
  await get('owner', download + '?grant=', 400);
  for (const value of [
    '',
    '29',
    '601',
    '1e2',
    '30s',
    '30&expiresIn=30',
    '-30',
    '30.5',
  ])
    await get('owner', issue + '?expiresIn=' + value, 400);
  const row = await db.document.findUniqueOrThrow({ where: { id } });
  assert.equal(row.fileUrl, 'https://private.invalid/document');
  assert.equal(row.deliveryMode, 'authenticated');
  assert.ok(row.objectKey);
  const legacy = await db.document.create({
    data: { ...file, uploadedBy: ids.owner },
  });
  const old = root + '/' + legacy.id;
  assert.equal((await get('owner', old)).canDownload, false);
  await get('owner', old + '/signed-url', 503);
  await get('owner', old + '/download', 503);
  await put('verifier', old + '/verify', {}, 404);
  const queue = await get('verifier', root + '/pending-verification');
  safe(queue);
  assert.deepEqual(
    queue.data.map((v: { id: string }) => v.id),
    [id],
  );
  assert.equal(
    (
      await put('verifier', root + '/verify/bulk', {
        documentIds: [legacy.id, evidence],
      })
    ).verified,
    0,
  );
  const expires = await get('owner', issue + '?expiresIn=30');
  const grant = new URL(
    expires.signedUrl,
    'https://test.invalid',
  ).searchParams.get('grant')!;
  await db.documentDownloadGrant.update({
    where: { id: grant },
    data: { expiresAt: new Date(0) },
  });
  await get('owner', expires.signedUrl, 404);
  const link = await get('owner', issue + '?expiresIn=600');
  assert.ok(link.signedUrl.startsWith(download + '?grant='));
  assert.ok(Date.parse(link.expiresAt) <= Date.now() + 600000);
  await get('anonymous', link.signedUrl, 401);
  await get('other', link.signedUrl, 404);
  await get(
    'owner',
    link.signedUrl.replace(id, evidence) + '&serviceRequestId=' + parent,
    404,
  );
  assert.equal(opens(), before);
  const response = await request(h.app.getHttpServer())
    .get(link.signedUrl)
    .set('Authorization', tokens.owner)
    .expect(200);
  assert.deepEqual(response.body, Buffer.from('fixture'));
  assert.match(
    response.headers['content-disposition'],
    /^attachment; filename="document-[a-f0-9-]+.bin"$/,
  );
  assert.match(response.headers['cache-control'], /no-store/);
  assert.equal(response.headers['x-content-type-options'], 'nosniff');
  assert.match(response.headers['content-security-policy'], /sandbox/);
  await get('owner', link.signedUrl, 404);
  assert.equal(opens(), before + 1);
  h.storage.fail = true;
  try {
    safe(await get('owner', download, 503));
  } finally {
    h.storage.fail = false;
  }
  const textFile = await db.document.create({
    data: {
      ...file,
      ...privateObject,
      objectKey: randomUUID(),
      fileType: 'text/plain',
      uploadedBy: ids.owner,
    },
  });
  const preview = await request(h.app.getHttpServer())
    .get(root + '/' + textFile.id + '/download?preview=true')
    .set('Authorization', tokens.owner)
    .expect(200);
  assert.match(preview.headers['content-type'], /^text\/plain/);
  assert.equal(preview.text, 'fixture');
  await get('owner', service, 404);
  await get('owner', service + '?serviceRequestId=' + other, 404);
  await get('other', service + scope, 404);
  await get('admin', service + scope, 404);
  await get(admin, service + scope);
  const pending = await get('provider', service + '/signed-url' + scope);
  const change = (assignedProviderId: string) =>
    db.serviceRequest.update({
      where: { id: parent },
      data: { assignedProviderId },
    });
  await change(ids.second);
  await get('provider', pending.signedUrl, 404);
  await get('second', service + '/download' + scope);
  await change(ids.provider);
  await db.providerUser.updateMany({
    where: { userId: ids.provider },
    data: { isActive: false },
  });
  await get('provider', service + scope, 404);
  await db.providerUser.updateMany({
    where: { userId: ids.provider },
    data: { isActive: true },
  });
  const uploads = () => h.effects.filter((e) => e.name === 'upload').length;
  const prior = uploads();
  const reader = h.sign(
    c.subjects.provider,
    ['user', 'provider'],
    ['service:read-documents'],
  );
  await request(h.app.getHttpServer())
    .post(root + '/upload')
    .field('requestType', 'service_request')
    .field('requestId', parent)
    .set('Authorization', reader)
    .attach('file', Buffer.from('fixture'), 'test.pdf')
    .expect(404);
  for (const [who, suffix, status] of [
    ['other', 'service_request', 404],
    ['owner', 'unknown', 400],
  ] as const) {
    await request(h.app.getHttpServer())
      .post(root + '/upload')
      .field('requestType', suffix)
      .field('requestId', parent)
      .set('Authorization', tokens[who])
      .attach('file', Buffer.from('fixture'), 'test.pdf')
      .expect(status);
  }
  assert.equal(uploads(), prior);
  await db.document.update({
    where: { id: evidence },
    data: { serviceAudience: 'internal' },
  });
  await get('owner', service + scope, 404);
  await get('provider', service + scope);
  await db.document.update({
    where: { id: evidence },
    data: { serviceAudience: null },
  });
  await get('provider', service + scope, 404);
  await db.document.update({
    where: { id: evidence },
    data: { serviceAudience: 'evidence' },
  });
  const audit = await db.auditLog.findMany({ where: { entityId: id } });
  safe(audit);
  for (const action of [
    'download_authorized',
    'temporary_access_issued',
    'download_denied',
    'download_failed',
    'download_completed',
    'metadata_viewed',
  ])
    assert.ok(
      audit.some((a) => a.action === 'document.' + action),
      action + ' ' + audit.map((a) => a.action).join(','),
    );
  assert.ok(!JSON.stringify(audit).includes(row.objectKey));
  assert.ok(!JSON.stringify(audit).includes(grant));
}
