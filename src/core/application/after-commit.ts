import { AsyncLocalStorage } from 'node:async_hooks';

type Effect = () => Promise<void>;
const pending = new AsyncLocalStorage<Effect[]>();

// A standalone command has already committed. A composed command must wait
// for the outer commit, and discard its notifications on rollback or retry.
export async function afterCommit(effect: Effect) {
  const queue = pending.getStore();
  if (queue) queue.push(effect);
  else await effect();
}
export async function deferUntilCommit<T>(transaction: () => Promise<T>) {
  const queue: Effect[] = [];
  const result = await pending.run(queue, transaction);
  for (const effect of queue) await effect();
  return result;
}
