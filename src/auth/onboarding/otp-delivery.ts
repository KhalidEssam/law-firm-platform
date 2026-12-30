import { Injectable } from '@nestjs/common';
import { writeFile, unlink, access, constants } from 'node:fs/promises';
import { digest, minute, secret } from '../sessions/session.config';

export abstract class OtpDelivery {
  abstract ready(): Promise<boolean>;
  abstract deliver(phone: string, code: string): Promise<void>;
}

// The local Docker image mounts /tmp in memory. Only the external test
// operator can inspect this inbox. No delivery endpoint or provider fallback.
@Injectable()
export class LocalOtpDelivery extends OtpDelivery {
  async ready() {
    return access('/tmp', constants.W_OK).then(
      () => true,
      () => false,
    );
  }
  async deliver(phone: string, code: string) {
    const path = '/tmp/onboarding-' + digest(phone);
    await writeFile(path, code, { mode: 0o600, flag: 'w' });
    const generation = secret();
    this.sent.set(path, generation);
    setTimeout(() => {
      if (this.sent.get(path) === generation) {
        this.sent.delete(path);
        void unlink(path).catch(() => undefined);
      }
    }, 5 * minute).unref();
  }
  private readonly sent = new Map<string, string>();
}

// No network implementation or provider credentials are registered. A provider
// must support idempotent delivery and explicitly identify retryable failures.
export interface SandboxTransport {
  healthy(): Promise<boolean>;
  send(message: {
    channel: 'sms' | 'whatsapp';
    phone: string;
    code: string;
    idempotencyKey: string;
    signal: AbortSignal;
  }): Promise<'sent' | 'retry' | 'rejected'>;
}
export class SandboxDelivery extends OtpDelivery {
  constructor(
    private readonly channel: 'sms' | 'whatsapp',
    private readonly adapter: SandboxTransport,
  ) {
    super();
  }
  async ready() {
    return this.adapter.healthy().catch(() => false);
  }
  async deliver(phone: string, code: string) {
    if (!(await this.ready())) throw new Error('OTP provider unavailable');
    const idempotencyKey = secret();
    for (let n = 0; n < 2; n++) {
      const result = await this.adapter.send({
        channel: this.channel,
        phone,
        code,
        idempotencyKey,
        signal: AbortSignal.timeout(3000),
      });
      if (result === 'sent') return;
      if (result !== 'retry') break;
    }
    throw new Error('OTP delivery failed');
  }
}
