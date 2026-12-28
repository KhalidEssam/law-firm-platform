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
  assert.equal(new Set(output).size, 15);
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
      data: { ...file, uploadedBy: ids.owner, ...fields },
    });
    const path = root + '/' + doc.id,
      query = '?' + key + '=' + id;
    await remove('owner', path, 404);
    await remove('owner', path + query, 403);
    await remove('admin', path + query + '&hardDelete=true', 400);
    await remove('admin', path + '?' + key + '=' + randomUUID(), 404);
    await remove('admin', path + query);
    assert.ok(
      (await db.document.findUniqueOrThrow({ where: { id: doc.id } }))
        .deletedAt,
    );
    await put('admin', path + '/restore', {}, 404);
    await put('admin', path + '/restore' + query);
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
      .attach('file', Buffer.from('fixture'), 'private.pdf');
    assert.equal(response.status, 201, JSON.stringify(response.body));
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
      data: { ...file, uploadedBy: ids.owner, serviceRequestId },
    });
  const sibling = await newFile(a.id),
    foreign = await newFile(b.id);
  await get(admin, root + '/storage/status');
  await get('owner', root);
  await get('owner', path);
  await get('owner', path + '/signed-url');
  await get('owner', root + '/' + ids.owner + '/statistics');
  await get(admin, root + '/pending-verification');
  assert.equal((await get('owner', batch)).data.length, 2);
  await put('verifier', path + '/verify');
  assert.equal((await fresh(standalone)).isVerified, true);
  await put('verifier', path + '/reject', { reason: 'Resubmit' });
  assert.equal((await fresh(standalone)).isVerified, false);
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
  await remove('owner', path);
  assert.ok((await fresh(standalone)).deletedAt);
  await remove('owner', path, 404);
  await get('owner', path, 404);
  await get('owner', path + '/signed-url', 404);
  await put('verifier', path + '/verify', {}, 400);
  await put('other', path + '/restore', {}, 404);
  await put('owner', path + '/restore');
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
  console.log('DOC-01: 15/15 document routes, requests:', requests.length);
}
