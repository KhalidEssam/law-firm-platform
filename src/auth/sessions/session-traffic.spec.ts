import { HttpException, UnauthorizedException } from '@nestjs/common';
import { SessionTraffic } from './session-traffic';

describe('Isolated gateway rate controls', () => {
  it('checks the Worker fingerprint and keeps separate budgets for callers and handlers', () => {
    const rate = new SessionTraffic();
    for (const invalid of [undefined, [], '127.0.0.1', 'x'.repeat(64)])
      expect(() => rate.client('start', invalid)).toThrow(
        UnauthorizedException,
      );
    for (let i = 0; i < 35; i++) rate.client('start', 'a'.repeat(64));
    expect(() => rate.client('start', 'a'.repeat(64))).toThrow(HttpException);
    rate.client('callback', 'a'.repeat(64));
    rate.client('start', 'b'.repeat(64));
  });
  it('counts rotations per family, logout across devices and resets the fixed window', () => {
    jest.useFakeTimers();
    try {
      const rate = new SessionTraffic();
      for (let i = 0; i < 5; i++) rate.authenticated('rotate', 's', 'u');
      expect(() => rate.authenticated('rotate', 's', 'u')).toThrow(
        'Session rate limit',
      );
      rate.authenticated('rotate', 'other', 'u');
      for (let i = 0; i < 15; i++) rate.authenticated('revoke', String(i), 'u');
      expect(() => rate.authenticated('all', 's', 'u')).toThrow(
        'Session rate limit',
      );
      rate.authenticated('all', 's2', 'u2');
      for (let i = 0; i < 30; i++) rate.authenticated('ownTickets', 's', 'u');
      expect(() => rate.authenticated('ownTickets', 's', 'u')).toThrow(
        'Session rate limit',
      );
      rate.authenticated('current', 's', 'u');
      jest.advanceTimersByTime(60000);
      rate.authenticated('rotate', 's', 'u');
    } finally {
      jest.useRealTimers();
    }
  });
});
