import { currentAssignment } from '../shared/assignment-transaction';
import { ConflictException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { ConsultationRequestRepository } from './prisma.repository';
import type {
  ConsultationTransaction,
  IConsultationRequestUnitOfWork,
} from '../../../core/domain/consultation/ports/consultation-request.repository';
export { CONSULTATION_UNIT_OF_WORK } from '../../../core/domain/consultation/ports/consultation-request.repository';

@Injectable()
export class PrismaConsultationUnitOfWork
  implements IConsultationRequestUnitOfWork
{
  constructor(private readonly prisma: PrismaService) {}
  async transaction<T>(
    work: (tx: ConsultationTransaction) => Promise<T>,
  ): Promise<T> {
    const current = currentAssignment();
    if (current) return work(new ConsultationRequestRepository(current));
    try {
      return await this.prisma.$transaction(
        (tx) => work(new ConsultationRequestRepository(tx)),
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
          throw new ConflictException(
            'Duplicate or concurrent consultation change',
          );
      }
      throw error;
    }
  }
}
