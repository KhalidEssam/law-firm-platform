import { AsyncLocalStorage } from 'node:async_hooks';
import { ConflictException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { deferUntilCommit } from '../../../core/application/after-commit';
import type { PrismaService } from '../../../prisma/prisma.service';

const scope = new AsyncLocalStorage<Prisma.TransactionClient>();
export const currentAssignment = () => scope.getStore();

export async function assignmentTransaction<T>(
  db: PrismaService,
  work: () => Promise<T>,
): Promise<T> {
  const existing = currentAssignment();
  if (existing) return work();
  for (let attempt = 1; ; attempt++) {
    try {
      return await deferUntilCommit(() =>
        db.$transaction((tx) => scope.run(tx, work), {
          isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
          timeout: 15000,
        }),
      );
    } catch (e) {
      if (!(e instanceof Prisma.PrismaClientKnownRequestError)) throw e;
      const adapter = e.meta?.driverAdapterError;
      const cause = adapter instanceof Error ? adapter.cause : undefined;
      const code =
        cause && typeof cause === 'object' && 'originalCode' in cause
          ? cause.originalCode
          : e.meta?.code;
      if (
        e.code !== 'P2034' &&
        !(e.code === 'P2010' && (code === '40001' || code === '40P01'))
      )
        throw e;
      if (attempt >= 3)
        throw new ConflictException('Concurrent assignment, retry');
    }
  }
}
