import { paymentRedactions } from '../../../common/logging/pino-logger.service';
import pino from 'pino';
import { BadRequestException } from '@nestjs/common';
import {
  CardDetails,
  expiry,
} from '../../domain/payment-method/value-objects/payment-method.vo';
import { displayDetails, verifiedMethod } from './method-policy';
import { TestPaymob } from '../../../../test/support/test-paymob';

describe('FIN-04 saved-card safety', () => {
  it('redacts payment credentials from structured request and callback logs', () => {
    let output = '';
    const logger = pino(
      { redact: paymentRedactions },
      {
        write(line: string) {
          output += line;
        },
      },
    );
    const req = {
      body: {
        obj: { token: 'synthetic-secret' },
        details: { cvv: 'synthetic-secret' },
      },
      rawBody: 'synthetic-secret',
      query: { hmac: 'synthetic-secret' },
    };
    logger.info({ req, message: { req }, providerTokenId: 'synthetic-secret' });
    expect(output).toContain('[Redacted]');
    expect(output).not.toContain('synthetic-secret');
  });
  it.each([
    { token: 'manual' },
    { cardNumber: '0000000000000000' },
    { cvv: '111' },
    { brand: { cvv: '111' } },
    { isVerified: true },
    { expiryMonth: '1x', expiryYear: '2032' },
    { expiryMonth: '13', expiryYear: '2032' },
    { iban: '12345678' },
  ])('rejects unsupported credential input %j', (data) => {
    expect(() => displayDetails('credit_card', data)).toThrow(
      BadRequestException,
    );
  });
  it('expires cards at the UTC start of the following month', () => {
    expect(expiry('02', '2028')?.toISOString()).toBe(
      '2028-03-01T00:00:00.000Z',
    );
    expect(expiry('12', '2029')?.toISOString()).toBe(
      '2030-01-01T00:00:00.000Z',
    );
    const today = new Date();
    expect(
      CardDetails.create({
        expiryMonth: String(today.getUTCMonth() + 1),
        expiryYear: String(today.getUTCFullYear()),
      }).isExpired(),
    ).toBe(false);
    expect(
      CardDetails.create({ expiryMonth: '01', expiryYear: '2020' }).isExpired(),
    ).toBe(true);
    expect(CardDetails.create({}).isExpired()).toBe(true);
  });
  it('excludes credentials in production', () => {
    const previous = process.env.NODE_ENV;
    try {
      process.env.NODE_ENV = 'production';
      expect(verifiedMethod()).toEqual({ id: { in: [] } });
    } finally {
      process.env.NODE_ENV = previous;
    }
  });
  it('checks each signed field before persisting a token reference', async () => {
    const g = new TestPaymob();
    await g.gateway.createCheckout({
      reference: 'example',
      currency: 'EGP',
      amountMinor: 1250n,
    });
    const { body, hmac } = g.card(100);
    const proof = g.gateway.verifyToken(
      Buffer.from(JSON.stringify(body)),
      hmac,
    );
    expect(proof?.lastFour).toBe('1234');
    expect(JSON.stringify(proof)).not.toContain(body.obj.token);
    for (const field of [
      'token',
      'order_id',
      'merchant_id',
      'email',
      'masked_pan',
      'id',
      'created_at',
      'card_subtype',
    ]) {
      expect(() =>
        g.gateway.verifyToken(
          Buffer.from(
            JSON.stringify({ ...body, obj: { ...body.obj, [field]: '321' } }),
          ),
          hmac,
        ),
      ).toThrow();
    }
  });
});
