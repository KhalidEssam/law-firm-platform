import { BadRequestException, Injectable } from '@nestjs/common';
import { NotificationChannel as Channel } from '../../../domain/notification/value-objects/notification-channel.enum';
import {
  isChannelEnabled,
  NotificationPreference,
} from '../../../domain/notification/entities/notification-preference.entity';
import type { Setting } from '../../../domain/notification/ports';
import {
  NotificationAccessPolicy as Access,
  type Actor,
} from '../notification-access.policy';
import { NotificationStore } from '../notification-store';

@Injectable()
export class PreferenceUseCases {
  constructor(private readonly store: NotificationStore) {}
  list(actor: Actor, id: string, channel?: Channel) {
    const owner = Access.owner(actor, id);
    return this.store.run((tx) => tx.preferences.list(owner, channel));
  }
  async overview(actor: Actor, id: string) {
    const preferences = await this.list(actor, id);
    const byChannel: Record<string, { eventType: string; enabled: boolean }[]> =
      {};
    for (const p of preferences)
      (byChannel[p.channel] ??= []).push({
        eventType: p.eventType,
        enabled: p.enabled,
      });
    return { userId: actor.userId, preferences, byChannel };
  }
  async channels(actor: Actor, id: string, eventType: string) {
    const rows = await this.list(actor, id);
    return Object.values(Channel).filter((channel) =>
      isChannelEnabled(rows, eventType, channel),
    );
  }
  set(actor: Actor, id: string, changes: Setting[]) {
    const owner = Access.owner(actor, id);
    if (
      !changes.length ||
      changes.length > 100 ||
      changes.some((p) => p.eventType === '*' || typeof p.enabled !== 'boolean')
    )
      throw new BadRequestException();
    return this.store.run(async (tx) => {
      const saved = await tx.preferences.set(owner, changes);
      await tx.audit(owner, 'notification.preferences.set', owner, {
        count: saved.length,
      });
      return saved;
    });
  }
  setChannel(actor: Actor, id: string, channel: Channel, enabled: boolean) {
    const owner = Access.owner(actor, id);
    return this.store.run(async (tx) => {
      await tx.preferences.setChannel(owner, channel, enabled);
      await tx.audit(owner, 'notification.preferences.channel', owner, {
        channel,
        enabled,
      });
    });
  }
  initialize(actor: Actor, id: string, reset = false) {
    const owner = Access.owner(actor, id);
    return this.store.run(async (tx) => {
      if (reset) await tx.preferences.clear(owner);
      else {
        const existing = await tx.preferences.list(owner);
        if (existing.length) return existing;
      }
      const defaults = NotificationPreference.createDefaultsForUser(owner);
      const saved = await tx.preferences.set(owner, defaults);
      await tx.audit(
        owner,
        reset
          ? 'notification.preferences.reset'
          : 'notification.preferences.initialize',
        owner,
        { count: saved.length },
      );
      return saved;
    });
  }
  clear(actor: Actor, id: string) {
    const owner = Access.owner(actor, id);
    return this.store.run(async (tx) => {
      const count = await tx.preferences.clear(owner);
      await tx.audit(owner, 'notification.preferences.delete', owner, {
        count,
      });
      return count;
    });
  }
}
