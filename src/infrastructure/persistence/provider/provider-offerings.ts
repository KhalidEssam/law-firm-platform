import { Injectable, BadRequestException } from '@nestjs/common';
import type { AuthorizationActor as Actor } from '../../../core/application/auth/authorization-actor';
import {
  ProviderOrganizationAccessPolicy as Policy,
  managers,
} from '../../../core/application/provider/provider-organization.policy';
import type {
  Price,
  ServiceCreate,
  ServiceEdit,
  ScheduleCreate,
  ScheduleEdit,
} from '../../../core/application/provider/provider.dto';
import {
  OrganizationTransaction,
  organization,
  present,
  changes,
} from './organization-transaction';

export function price(d?: Price) {
  if (!d) return;
  if (d.type === 'range') {
    if (
      d.amount !== undefined ||
      d.minAmount === undefined ||
      d.maxAmount === undefined ||
      d.minAmount > d.maxAmount
    )
      throw new BadRequestException('Invalid range');
    return {
      type: d.type,
      currency: d.currency,
      minAmount: d.minAmount,
      maxAmount: d.maxAmount,
    };
  }
  if (
    d.amount === undefined ||
    d.minAmount !== undefined ||
    d.maxAmount !== undefined
  )
    throw new BadRequestException('Expected a single amount');
  return { type: d.type, currency: d.currency, amount: d.amount };
}
const serviceFields = {
  id: true,
  providerId: true,
  serviceId: true,
  isActive: true,
};
@Injectable()
export class ProviderOfferings {
  constructor(private readonly store: OrganizationTransaction) {}
  offer(actor: Actor, d: ServiceCreate) {
    return this.store.run(
      actor,
      managers,
      'create:provider-service',
      async (tx, authorized) => {
        await organization(tx, authorized, d.providerId);
        present(
          await tx.service.findFirst({
            where: { id: d.serviceId, isActive: true },
            select: { id: true },
          }),
        );
        return tx.providerService.create({
          data: {
            providerId: d.providerId,
            serviceId: d.serviceId,
            customPricing: price(d.pricing),
          },
          select: serviceFields,
        });
      },
    );
  }
  service(actor: Actor, id: string, d?: ServiceEdit) {
    return this.store.run(
      actor,
      managers,
      d ? 'update:provider-service' : 'delete:provider-service',
      async (tx, authorized) => {
        const { providerId } = present(
          await tx.providerService.findUnique({
            where: { id },
            select: { providerId: true },
          }),
        );
        await organization(tx, authorized, providerId);
        const where = { id, providerId };
        if (!d)
          return tx.providerService.delete({ where, select: serviceFields });
        changes(d);
        return tx.providerService.update({
          where: { ...where, service: { isActive: true } },
          data: { customPricing: price(d.pricing), isActive: d.isActive },
          select: serviceFields,
        });
      },
    );
  }
  open(actor: Actor, d: ScheduleCreate) {
    return this.store.run(
      actor,
      managers,
      'create:provider-schedule',
      async (tx, authorized) => {
        await organization(tx, authorized, d.providerId);
        Policy.schedule(d.startTime, d.endTime);
        return tx.providerSchedule.create({
          data: {
            providerId: d.providerId,
            dayOfWeek: d.dayOfWeek,
            startTime: d.startTime,
            endTime: d.endTime,
          },
        });
      },
    );
  }
  hours(actor: Actor, id: string, d?: ScheduleEdit) {
    return this.store.run(
      actor,
      managers,
      d ? 'update:provider-schedule' : 'delete:provider-schedule',
      async (tx, authorized) => {
        const old = present(
          await tx.providerSchedule.findUnique({ where: { id } }),
        );
        await organization(tx, authorized, old.providerId);
        const where = { id, providerId: old.providerId };
        if (!d) return tx.providerSchedule.delete({ where });
        changes(d);
        Policy.schedule(d.startTime ?? old.startTime, d.endTime ?? old.endTime);
        return tx.providerSchedule.update({
          where,
          data: {
            startTime: d.startTime,
            endTime: d.endTime,
            isAvailable: d.isAvailable,
          },
        });
      },
    );
  }
}
