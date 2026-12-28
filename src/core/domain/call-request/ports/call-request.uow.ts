import type { ICallRequestRepository } from './call-request.repository';
export const CALL_REQUEST_UNIT_OF_WORK = Symbol('ICallRequestUnitOfWork');
export interface ICallRequestUnitOfWork {
  transaction<T>(work: (tx: ICallRequestRepository) => Promise<T>): Promise<T>;
}
