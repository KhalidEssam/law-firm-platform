import { HttpException, UnauthorizedException } from '@nestjs/common';
import { minute } from './session.config';

// Per process, in addition to Nest's proxy-wide per-handler ceiling.
// Buckets are bounded even when many distinct clients arrive during one window.
export class SessionTraffic {
  private deadline = 0;
  private readonly counts = new Map<string, number>();
  private take(bucket: string, limit: number) {
    const now = Date.now();
    if (now >= this.deadline) {
      this.counts.clear();
      this.deadline = now + minute;
    }
    const used = this.counts.get(bucket) ?? 0;
    if (used >= limit || (!used && this.counts.size >= 4096))
      throw new HttpException('Session rate limit', 429);
    this.counts.set(bucket, used + 1);
  }
  client(operation: string, fingerprint: unknown) {
    if (typeof fingerprint !== 'string' || !/^[a-f0-9]{64}$/.test(fingerprint))
      throw new UnauthorizedException();
    const limit =
      operation === 'start' ? 35 : operation === 'callback' ? 45 : 90;
    this.take('client:' + operation + ':' + fingerprint, limit);
  }
  authenticated(operation: string, sessionId: string, userId: string) {
    if (operation === 'rotate') this.take('rotate:' + sessionId, 5);
    else if (['revoke', 'logout', 'all'].includes(operation))
      this.take('logout:' + userId, 15);
    else
      this.take(
        'read:' + operation + ':' + sessionId,
        operation === 'ownTickets' ? 30 : 75,
      );
  }
}
