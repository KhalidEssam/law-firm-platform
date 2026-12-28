import { ConflictException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { PrismaSupportTicketRepository } from './prisma-support-ticket.repository';
import type {
  ISupportTicketRepository,
  SupportTicketUnitOfWork,
} from '../../../core/domain/support-ticket/ports';
export { SUPPORT_TICKET_UOW } from '../../../core/domain/support-ticket/ports';

@Injectable()
export class PrismaSupportTicketUnitOfWork implements SupportTicketUnitOfWork {
  constructor(private readonly prisma: PrismaService) {}
  async transaction<T>(
    work: (tx: ISupportTicketRepository) => Promise<T>,
  ): Promise<T> {
    try {
      return await this.prisma.$transaction(
        (tx) => work(new PrismaSupportTicketRepository(tx)),
        {
          isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
          timeout: 15000,
        },
      );
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError) {
        const adapter = error.meta?.driverAdapterError;
        const cause = adapter instanceof Error ? adapter.cause : undefined;
        const code =
          cause && typeof cause === 'object' && 'originalCode' in cause
            ? cause.originalCode
            : error.meta?.code;
        if (
          ['P2034', 'P2025', 'P2002'].includes(error.code) ||
          (error.code === 'P2010' && (code === '40001' || code === '40P01'))
        )
          throw new ConflictException('Duplicate or concurrent ticket change');
      }
      throw error;
    }
  }
}
