import { randomUUID } from 'node:crypto';
import {
  ForbiddenException,
  NotFoundException,
  BadRequestException,
  ConflictException,
} from '@nestjs/common';
import { SupportTicketAccessPolicy } from './support-ticket-access.policy';
import { SupportTicket } from '../../domain/support-ticket/entities';
import {
  TicketCategory,
  TicketCategoryEnum,
} from '../../domain/support-ticket/value-objects/ticket-category.vo';
import type {
  ISupportTicketRepository,
  TicketSnapshot,
} from '../../domain/support-ticket/ports';
import type { AuthorizationActor } from '../auth/authorization-actor';
import {
  CreateSupportTicketUseCase,
  ResolveTicketUseCase,
  GetSupportTicketByNumberUseCase,
  UpdateTicketDetailsUseCase,
} from './use-cases';

function setup() {
  const owner: AuthorizationActor = {
    status: 'active',
    userId: randomUUID(),
    roles: ['user'],
    permissions: [
      'create:support-tickets',
      'read:support-tickets',
      'update:support-tickets',
    ],
  };
  const agent: AuthorizationActor = {
    ...owner,
    userId: randomUUID(),
    roles: ['user', 'support_agent'],
  };
  const input = {
    subject: 'Private ticket',
    description: 'My private support request',
    category: TicketCategoryEnum.COMPLAINT,
  };
  const ticket = SupportTicket.create({
    ...input,
    subscriberId: owner.userId,
    category: TicketCategory.complaint(),
  }).assign({ assignedTo: agent.userId });
  const snapshot = { ticket, version: 4 };
  const grants = jest.fn().mockResolvedValue([
    { role: 'user', permissions: owner.permissions },
    {
      role: 'support_agent',
      permissions: ['read:support-tickets', 'update:support-tickets'],
    },
  ]);
  const tx = {
    grants,
    find: jest.fn().mockResolvedValue(snapshot),
    create: jest.fn(async (t: SupportTicket) => ({ ticket: t, version: 0 })),
    record: jest.fn(),
    save: jest.fn(async (previous: TicketSnapshot, ticket: SupportTicket) => ({
      ticket,
      version: previous.version + 1,
    })),
    files: jest.fn().mockResolvedValue([]),
    saveFile: jest.fn(),
  };
  const policy = new SupportTicketAccessPolicy({
    transaction: (work) => work(tx as unknown as ISupportTicketRepository),
  });
  return { tx, owner, agent, policy, ticket, input };
}
describe('Support tickets without HTTP guards', () => {
  it('checks account status before opening a transaction', async () => {
    const { tx, owner, policy, ticket } = setup();
    await expect(
      policy.get({ ...owner, status: 'pending' }, { id: ticket.id }),
    ).rejects.toThrow(ForbiddenException);
    expect(tx.grants).not.toHaveBeenCalled();
  });
  it('rejects ownership and priority from direct callers', async () => {
    const { tx, owner, policy, input } = setup();
    const create = new CreateSupportTicketUseCase(policy);
    const forged = { ...input, subscriberId: randomUUID(), priority: 'urgent' };
    await expect(create.execute(owner, forged)).rejects.toThrow(
      BadRequestException,
    );
    expect(tx.create).not.toHaveBeenCalled();
    expect(await create.execute(owner, input)).toMatchObject({
      subscriberId: owner.userId,
      priority: 'high',
      status: 'open',
    });
    expect(tx.record).toHaveBeenCalledWith(
      owner.userId,
      'create',
      expect.anything(),
    );
  });
  it('scopes ticket number reads and rejects mismatched results', async () => {
    const { tx, owner, policy, ticket } = setup();
    const read = new GetSupportTicketByNumberUseCase(policy);
    const other = { ...owner, userId: randomUUID() };
    await expect(read.execute(other, ticket.ticketNumber)).rejects.toThrow(
      NotFoundException,
    );
    expect(tx.find).toHaveBeenCalledWith(
      { ticketNumber: ticket.ticketNumber },
      { kind: 'owner', userId: other.userId },
      false,
    );
    expect(await read.execute(owner, ticket.ticketNumber)).not.toHaveProperty(
      'assignedTo',
    );
  });
  it('requires a role-specific grant in addition to claims', async () => {
    const { tx, agent, policy, ticket } = setup();
    tx.grants.mockResolvedValue([
      { role: 'user', permissions: agent.permissions },
      { role: 'support_agent', permissions: ['read:support-tickets'] },
    ]);
    await expect(
      new ResolveTicketUseCase(policy).execute(agent, ticket.id),
    ).rejects.toThrow(ForbiddenException);
    expect(tx.find).not.toHaveBeenCalled();
  });
  it('denies agent actions to a customer who is also an agent', async () => {
    const { tx, agent, owner, policy, ticket } = setup();
    tx.find.mockResolvedValue({
      ticket: ticket.assign({ assignedTo: owner.userId }),
      version: 1,
    });
    await expect(
      policy.change({ ...owner, roles: agent.roles }, ticket.id, {
        action: 'resolve',
      }),
    ).rejects.toThrow(NotFoundException);
    expect(tx.save).not.toHaveBeenCalled();
  });
  it('checks the current assignment and locks before recording a resolution', async () => {
    const { tx, agent, policy, ticket } = setup();
    const resolve = new ResolveTicketUseCase(policy);
    await expect(
      resolve.execute({ ...agent, userId: randomUUID() }, ticket.id),
    ).rejects.toThrow(NotFoundException);
    const result = await resolve.execute(agent, ticket.id);
    expect(tx.find).toHaveBeenLastCalledWith(
      { id: ticket.id },
      { kind: 'agent', userId: agent.userId },
      true,
    );
    expect(result.status).toBe('resolved');
    expect(tx.record).toHaveBeenCalledWith(
      agent.userId,
      'resolve',
      expect.objectContaining({ version: 5 }),
      ticket,
    );
  });
  it('denies changes after progress and rejects empty edits', async () => {
    const { tx, owner, policy, ticket } = setup();
    const edit = new UpdateTicketDetailsUseCase(policy);
    await expect(edit.execute(owner, ticket.id, {})).rejects.toThrow(
      BadRequestException,
    );
    tx.find.mockResolvedValue({ ticket: ticket.startProgress(), version: 1 });
    await expect(
      edit.execute(owner, ticket.id, { subject: 'Changed complaint' }),
    ).rejects.toThrow(ConflictException);
    expect(tx.save).not.toHaveBeenCalled();
  });
  it('requires both report and read even for supervisors', async () => {
    const { tx, owner, policy } = setup();
    const permissions = ['read:support-tickets'];
    tx.grants.mockResolvedValue([{ role: 'admin', permissions }]);
    await expect(
      policy.statistics({ ...owner, roles: ['admin'], permissions }, {}),
    ).rejects.toThrow(ForbiddenException);
  });
  it('keeps internal files out of the customer projection', async () => {
    const { tx, owner, agent, policy, ticket } = setup();
    await policy.files({ ...owner, roles: agent.roles }, ticket.id);
    expect(tx.files).toHaveBeenCalledWith(ticket.id, ['evidence', 'released']);
    await policy.files(agent, ticket.id);
    expect(tx.files).toHaveBeenLastCalledWith(ticket.id, [
      'evidence',
      'released',
      'internal',
    ]);
  });
  it('checks assignment again when storage returns', async () => {
    const { tx, agent, policy, ticket } = setup();
    await policy.upload(agent, ticket.id);
    tx.find.mockResolvedValue({
      ticket: ticket.assign({ assignedTo: randomUUID() }),
      version: 5,
    });
    await expect(
      policy.upload(agent, ticket.id, {
        id: randomUUID(),
        uploadedBy: agent.userId,
        fileName: 'file.pdf',
        fileType: 'application/pdf',
        fileUrl: 'https://example.test/file',
        fileSize: 100,
        uploadedAt: new Date(),
      }),
    ).rejects.toThrow(NotFoundException);
    expect(tx.saveFile).not.toHaveBeenCalled();
  });
});
