import type { AuthorizationActor } from '../../auth/authorization-actor';
import { BillingAccessPolicy } from '../policies/billing-access.policy';
import { requireSource } from '../policies/billing-ownership.policy';
// ============================================
// MEMBERSHIP INVOICE USE CASES
// src/core/application/billing/use-cases/membership-invoice.use-cases.ts
// ============================================

import {
  Injectable,
  NotFoundException,
  ConflictException,
} from '@nestjs/common';
import { MembershipInvoice } from '../../../domain/billing/entities/membership-invoice.entity';
import {
  Money,
  CurrencyEnum,
} from '../../../domain/billing/value-objects/money.vo';
import { InvoiceStatusEnum } from '../../../domain/billing/value-objects/invoice-status.vo';
import { MembershipInvoiceListOptions } from '../../../domain/billing/ports/membership-invoice.repository';
import {
  CreateMembershipInvoiceDto,
  ListMembershipInvoicesQueryDto,
} from '../dto/membership-invoice.dto';

// ============================================
// CREATE INVOICE
// ============================================
@Injectable()
export class CreateMembershipInvoiceUseCase {
  constructor(private readonly access: BillingAccessPolicy) {}
  async execute(
    actor: AuthorizationActor,
    dto: CreateMembershipInvoiceDto,
  ): Promise<MembershipInvoice> {
    return this.access.write(actor, 'invoice.create', async (db) => {
      await requireSource(db, 'membership', dto.membershipId);
      const invoiceNumber = MembershipInvoice.generateInvoiceNumber('INV');

      const invoice = MembershipInvoice.create({
        membershipId: dto.membershipId,
        invoiceNumber,
        amount: Money.create({
          amount: dto.amount,
          currency: dto.currency ?? CurrencyEnum.EGP,
        }),
        dueDate: new Date(dto.dueDate),
      });

      return await db.invoices.create(invoice);
    });
  }
}

// ============================================
// GET INVOICE BY ID
// ============================================
@Injectable()
export class GetMembershipInvoiceByIdUseCase {
  constructor(private readonly access: BillingAccessPolicy) {}
  async execute(
    actor: AuthorizationActor,
    id: string,
  ): Promise<MembershipInvoice> {
    const { db, ownerId } = this.access.read(actor, 'invoices');
    const invoice = await db.invoices.findById(id, ownerId);
    if (!invoice) {
      throw new NotFoundException();
    }
    return invoice;
  }
}

// ============================================
// GET INVOICE BY NUMBER
// ============================================
@Injectable()
export class GetMembershipInvoiceByNumberUseCase {
  constructor(private readonly access: BillingAccessPolicy) {}
  async execute(
    actor: AuthorizationActor,
    invoiceNumber: string,
  ): Promise<MembershipInvoice> {
    const { db, ownerId } = this.access.read(actor, 'invoices');
    const invoice = await db.invoices.findByInvoiceNumber(
      invoiceNumber,
      ownerId,
    );
    if (!invoice) {
      throw new NotFoundException();
    }
    return invoice;
  }
}

// ============================================
// LIST INVOICES
// ============================================
@Injectable()
export class ListMembershipInvoicesUseCase {
  constructor(private readonly access: BillingAccessPolicy) {}
  async execute(
    actor: AuthorizationActor,
    query: ListMembershipInvoicesQueryDto,
  ): Promise<{
    invoices: MembershipInvoice[];
    total: number;
  }> {
    const db = this.access.staffRead(actor, 'invoices');
    const options: MembershipInvoiceListOptions = {
      membershipId: query.membershipId,
      status: query.status as InvoiceStatusEnum,
      dueBefore: query.dueBefore ? new Date(query.dueBefore) : undefined,
      dueAfter: query.dueAfter ? new Date(query.dueAfter) : undefined,
      limit: query.limit ?? 20,
      offset: query.offset ?? 0,
      orderBy: query.orderBy as 'createdAt' | 'dueDate' | 'amount',
      orderDir: query.orderDir as 'asc' | 'desc',
    };

    const [invoices, total] = await Promise.all([
      db.invoices.list(options),
      db.invoices.count(options),
    ]);

    return { invoices, total };
  }
}

// ============================================
// GET INVOICES BY MEMBERSHIP
// ============================================
@Injectable()
export class GetInvoicesByMembershipUseCase {
  constructor(private readonly access: BillingAccessPolicy) {}
  async execute(
    actor: AuthorizationActor,
    membershipId: string,
  ): Promise<MembershipInvoice[]> {
    return this.access.membershipRead(actor, membershipId, (db, ownerId) =>
      db.invoices.findByMembershipId(membershipId, ownerId),
    );
  }
}

// ============================================
// MARK INVOICE AS PAID
// ============================================
@Injectable()
export class MarkInvoicePaidUseCase {
  constructor(private readonly access: BillingAccessPolicy) {}
  async execute(
    actor: AuthorizationActor,
    id: string,
  ): Promise<MembershipInvoice> {
    return this.access.write(actor, 'invoice.pay', async (db) => {
      const invoice = await db.invoices.findById(id);
      if (!invoice) {
        throw new NotFoundException(`Invoice with ID ${id} not found`);
      }

      if (!invoice.status.canBePaid()) {
        throw new ConflictException(
          `Cannot mark invoice as paid. Current status: ${invoice.status.getValue()}`,
        );
      }

      const updatedInvoice = invoice.markAsPaid();
      return await db.invoices.update(updatedInvoice);
    });
  }
}

// ============================================
// MARK INVOICE AS OVERDUE
// ============================================
@Injectable()
export class MarkInvoiceOverdueUseCase {
  constructor(private readonly access: BillingAccessPolicy) {}
  async execute(
    actor: AuthorizationActor,
    id: string,
  ): Promise<MembershipInvoice> {
    return this.access.write(actor, 'invoice.overdue', async (db) => {
      const invoice = await db.invoices.findById(id);
      if (!invoice) {
        throw new NotFoundException(`Invoice with ID ${id} not found`);
      }

      if (!invoice.status.canBeMarkedOverdue()) {
        throw new ConflictException(
          `Cannot mark invoice as overdue. Current status: ${invoice.status.getValue()}`,
        );
      }

      const updatedInvoice = invoice.markAsOverdue();
      return await db.invoices.update(updatedInvoice);
    });
  }
}

// ============================================
// CANCEL INVOICE
// ============================================
@Injectable()
export class CancelMembershipInvoiceUseCase {
  constructor(private readonly access: BillingAccessPolicy) {}
  async execute(
    actor: AuthorizationActor,
    id: string,
  ): Promise<MembershipInvoice> {
    return this.access.write(actor, 'invoice.cancel', async (db) => {
      const invoice = await db.invoices.findById(id);
      if (!invoice) {
        throw new NotFoundException(`Invoice with ID ${id} not found`);
      }

      if (!invoice.status.canBeCancelled()) {
        throw new ConflictException(
          `Cannot cancel invoice. Current status: ${invoice.status.getValue()}`,
        );
      }

      const updatedInvoice = invoice.cancel();
      return await db.invoices.update(updatedInvoice);
    });
  }
}

// ============================================
// GET OVERDUE INVOICES
// ============================================
@Injectable()
export class GetOverdueInvoicesUseCase {
  constructor(private readonly access: BillingAccessPolicy) {}
  async execute(actor: AuthorizationActor): Promise<MembershipInvoice[]> {
    const db = this.access.staffRead(actor, 'invoices');
    return await db.invoices.findOverdueInvoices();
  }
}

// ============================================
// GET INVOICES DUE SOON
// ============================================
@Injectable()
export class GetInvoicesDueSoonUseCase {
  constructor(private readonly access: BillingAccessPolicy) {}
  async execute(
    actor: AuthorizationActor,
    daysAhead: number = 7,
  ): Promise<MembershipInvoice[]> {
    const db = this.access.staffRead(actor, 'invoices');
    return await db.invoices.findDueSoon(daysAhead);
  }
}

// ============================================
// GET UNPAID INVOICES BY MEMBERSHIP
// ============================================
@Injectable()
export class GetUnpaidInvoicesByMembershipUseCase {
  constructor(private readonly access: BillingAccessPolicy) {}
  async execute(
    actor: AuthorizationActor,
    membershipId: string,
  ): Promise<MembershipInvoice[]> {
    return this.access.membershipRead(actor, membershipId, (db, ownerId) =>
      db.invoices.findUnpaidByMembershipId(membershipId, ownerId),
    );
  }
}

// ============================================
// GET TOTAL UNPAID AMOUNT
// ============================================
@Injectable()
export class GetTotalUnpaidAmountUseCase {
  constructor(private readonly access: BillingAccessPolicy) {}
  async execute(
    actor: AuthorizationActor,
    membershipId: string,
  ): Promise<number> {
    return this.access.membershipRead(actor, membershipId, (db, ownerId) =>
      db.invoices.getTotalUnpaidAmount(membershipId, ownerId),
    );
  }
}

// ============================================
// DELETE INVOICE
// ============================================
@Injectable()
export class DeleteMembershipInvoiceUseCase {
  constructor(private readonly access: BillingAccessPolicy) {}
  async execute(actor: AuthorizationActor, id: string): Promise<void> {
    await this.access.write(actor, 'invoice.delete', async (db) => {
      const invoice = await db.invoices.findById(id);
      if (!invoice) {
        throw new NotFoundException(`Invoice with ID ${id} not found`);
      }

      // Only allow deleting cancelled invoices
      if (!invoice.status.isCancelled()) {
        throw new ConflictException('Only cancelled invoices can be deleted');
      }

      await db.invoices.delete(id);
      return { id };
    });
  }
}
