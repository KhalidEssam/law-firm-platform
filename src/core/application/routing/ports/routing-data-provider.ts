import type { ProviderInfo } from '../../../domain/routing/value-objects/provider-target.vo';
import type { RequestType } from '../../../domain/routing/value-objects/request-type.vo';
import type { ProviderWorkload } from '../dto/routing-rule.dto';
export interface ServiceState {
  id: string;
  subscriberId: string;
  category: string | null;
  status: string;
  assignedProviderId: string | null;
}
export interface IRoutingDataProvider {
  providers(type: RequestType): Promise<ProviderInfo[]>;
  workload(): Promise<ProviderWorkload[]>;
  activeWorker(userId: string): Promise<boolean>;
  service(id: string): Promise<ServiceState | null>;
  recordServiceAssignment(
    previous: ServiceState,
    providerId: string,
    actorId: string,
    reason?: string,
  ): Promise<void>;
}
export const ROUTING_DATA_PROVIDER = Symbol('IRoutingDataProvider');
