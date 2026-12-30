import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
  type OnModuleInit,
} from '@nestjs/common';
import { createHmac, randomInt } from 'node:crypto';
import { OtpDelivery } from './otp-delivery';
import type { IncomingHttpHeaders } from 'node:http';
import { isEmail } from 'class-validator';
import { PrismaService } from '../../prisma/prisma.service';
import type { VerifiedIdentity } from '../types/authenticated-user.types';
import { digest, minute, secret } from '../sessions/session.config';
import type {
  Confirmation,
  Profile,
  SendCode,
  CheckCode,
} from './onboarding.controller';

type Operation =
  | 'register'
  | 'current'
  | 'profile'
  | 'send'
  | 'verify'
  | 'submit'
  | 'cancel';
type Result = { state: string; expiresAt: Date; ending: string | null };
const mint = () => 'ob1_' + secret();
const bound = (token: string, browser: string) => digest(token + ':' + browser);
const proof = (token: string, code: string) =>
  createHmac('sha256', process.env.LOCAL_OTP_SECRET!)
    .update(token + ':' + code)
    .digest('hex');

export function normalizeMobile(input: string) {
  const phone = input.replace(/[ ()-]/g, '');
  if (
    !/^\+[1-9]\d{7,14}$/.test(phone) ||
    (phone.startsWith('+20') && !/^\+201[0125]\d{8}$/.test(phone))
  )
    throw new BadRequestException('Invalid international mobile');
  return phone;
}

@Injectable()
export class CustomerOnboarding implements OnModuleInit {
  constructor(
    private readonly db: PrismaService,
    private readonly delivery: OtpDelivery,
  ) {}
  async onModuleInit() {
    const [row] = await this.db.$queryRaw<
      { ok: boolean }[]
    >`SELECT enrollment.ready() AS ok`;
    if (!row?.ok || !(await this.delivery.ready()))
      throw new Error('Local onboarding database permissions required');
  }
  async sharedLimit(operation: string, client: unknown) {
    if (typeof client !== 'string' || !/^[a-f0-9]{64}$/.test(client))
      throw new UnauthorizedException();
    const [row] = await this.db.$queryRaw<
      { ok: boolean }[]
    >`SELECT enrollment.traffic(${operation},${client}) AS ok`.catch(() => {
      throw new ServiceUnavailableException('Session control unavailable');
    });
    if (!row?.ok) throw new HttpException('Try later', 429);
  }
  async open(
    identity: VerifiedIdentity,
    client: string,
    browser: string,
    expiry: Date,
    mfa: Date | null,
    started: Date,
  ) {
    const { sub, issuer, email } = identity;
    if (
      identity.kind !== 'human' ||
      !identity.emailVerified ||
      !email ||
      !isEmail(email) ||
      !identity.loginAt ||
      identity.roles.some((r) => r !== 'user') ||
      (!sub.startsWith('auth0|') && (!sub.startsWith('google-oauth2|') || !mfa))
    )
      throw new ForbiddenException();
    const onboardingToken = mint();
    const expiresAt = new Date(
      Math.min(expiry.getTime(), Date.now() + 10 * minute),
    );
    const [row] = await this.db.$queryRaw<
      { ok: boolean }[]
    >`SELECT enrollment.begin_flow(
   ${issuer},${sub},${email.toLowerCase()},${client},${bound(onboardingToken, browser)},${expiresAt}::timestamptz,${started}::timestamptz
   ) AS ok`;
    if (!row?.ok) throw new ForbiddenException();
    return { onboardingToken, expiresAt };
  }
  async act(
    headers: IncomingHttpHeaders,
    op: Operation,
    body?: Confirmation | Profile | SendCode | CheckCode,
  ) {
    const token = /^Bearer (ob1_[\w-]{43})$/.exec(
      headers.authorization ?? '',
    )?.[1];
    const browser = headers['x-onboarding-binding'],
      client = headers['x-session-client'];
    if (
      !token ||
      typeof browser !== 'string' ||
      !/^[\w-]{43}$/.test(browser) ||
      typeof client !== 'string' ||
      !/^[a-f0-9]{64}$/.test(client)
    )
      throw new UnauthorizedException();
    const next = mint();
    const data: Record<string, unknown> = {};
    let delivery: { phone: string; code: string } | undefined;
    if (op === 'send' && body && 'phone' in body) {
      const phone = normalizeMobile(body.phone);
      const code = randomInt(1000000).toString().padStart(6, '0');
      delivery = { phone, code };
      Object.assign(data, { phone, proof: proof(next, code) });
    } else if (op === 'verify' && body && 'code' in body)
      data.proof = proof(token, body.code);
    else if (op === 'profile' && body && 'fullName' in body)
      Object.assign(data, body);
    else if (
      (op === 'submit' || op === 'register') &&
      body &&
      'confirm' in body &&
      body.confirm === true
    )
      data.confirm = true;
    else if (op !== 'current' && op !== 'cancel')
      throw new BadRequestException();
    const raw = JSON.stringify(data);
    // Errors from committed counters must be translated outside the transaction.
    const run = () =>
      this.db.$transaction(
        async (tx) => {
          const [row] = await tx.$queryRaw<
            Result[]
          >`SELECT * FROM enrollment.act(
      ${bound(token, browser)},${bound(next, browser)},${process.env.SESSION_CLIENT_ID},${client},${op},${raw}::jsonb)`;
          return row;
        },
        { isolationLevel: 'Serializable' },
      );
    let result: Result;
    for (let attempt = 0; ; attempt++) {
      try {
        result = await run();
        break;
      } catch (e) {
        const error = e as {
          code?: string;
          meta?: { code?: string };
          message?: string;
        };
        if (
          attempt < 2 &&
          (error.code === 'P2034' ||
            error.meta?.code === '40001' ||
            error.message === 'TransactionWriteConflict')
        )
          continue;
        throw new ServiceUnavailableException('Onboarding unavailable');
      }
    }
    if (!result || result.state === 'expired')
      throw new UnauthorizedException();
    if (result.state === 'blocked') throw new ForbiddenException();
    if (result.state === 'limited') throw new HttpException('Try later', 429);
    if (result.state === 'invalid')
      throw new BadRequestException('Verification failed');
    if (result.state === 'conflict')
      throw new ConflictException('Review required');
    if (op === 'cancel') return;
    if (delivery) {
      try {
        await this.delivery.deliver(delivery.phone, delivery.code);
      } catch {
        // Never clear a newer challenge after a late provider error.
        await this.db
          .$queryRaw`SELECT enrollment.failed_delivery(${bound(next, browser)})`.catch(
          () => {
            throw new ServiceUnavailableException(
              'Delivery recovery unavailable',
            );
          },
        );
        throw new ServiceUnavailableException('Delivery unavailable');
      }
    }
    return {
      state: result.state,
      ending: result.ending,
      expiresAt: result.expiresAt,
      ...(op !== 'current' ? { onboardingToken: next } : {}),
    };
  }
}
