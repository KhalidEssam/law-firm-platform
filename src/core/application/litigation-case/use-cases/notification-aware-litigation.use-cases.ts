import { Injectable, Logger } from '@nestjs/common';
import { NotificationIntegrationService } from '../../notification/notification-integration.service';
import type { LitigationCase } from '../../../domain/litigation-case/entities/litigation-case.entity';

// The policy calls this only after the case, history and audit transaction succeeds.
@Injectable()
export class LitigationNotifications {
  constructor(private readonly service: NotificationIntegrationService) {}
  async send(action: string, c: LitigationCase) {
    const {
      id: caseId,
      caseNumber,
      subscriberId,
      title,
      caseType,
      assignedProviderId: providerId,
      quoteAmount,
      quoteCurrency: currency,
      quoteValidUntil: validUntil,
    } = c;
    const base = { caseId, caseNumber, subscriberId, title, caseType };
    const n = this.service;
    try {
      switch (action) {
        case 'create':
          await n.notifyLitigationCaseCreated(base);
          break;
        case 'assign':
        case 'reassign':
          if (providerId)
            await Promise.all([
              n.notifyLitigationCaseAssignedToSubscriber({
                ...base,
                providerId,
              }),
              n.notifyLitigationCaseAssignedToProvider({ ...base, providerId }),
            ]);
          break;
        case 'quote':
          if (quoteAmount && currency && validUntil)
            await n.notifyLitigationQuoteSent({
              ...base,
              quoteAmount,
              currency,
              validUntil,
            });
          break;
        case 'accept':
          if (providerId && quoteAmount && currency)
            await n.notifyLitigationQuoteAccepted({
              ...base,
              quoteAmount,
              currency,
              providerId,
            });
          break;
        case 'pay':
          if (quoteAmount && currency && providerId)
            await n.notifyLitigationPaymentReceived({
              ...base,
              amount: quoteAmount,
              currency,
              providerId,
            });
          break;
        case 'activate':
          await n.notifyLitigationCaseActivated(base);
          break;
        case 'close':
          await n.notifyLitigationCaseClosed(base);
          break;
        case 'cancel':
          await n.notifyLitigationCaseCancelled(base);
          break;
        case 'refund':
          if (quoteAmount && currency)
            await n.notifyLitigationRefundProcessed({
              ...base,
              refundAmount: quoteAmount,
              currency,
            });
          break;
      }
    } catch {
      Logger.warn(
        'Litigation notification failed after commit',
        LitigationNotifications.name,
      );
    }
  }
}
