// src/prisma/prisma.service.ts
import { Injectable, OnModuleInit, OnModuleDestroy } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';
import 'dotenv/config';
import { sessionMode } from '../auth/sessions/session.config';

@Injectable()
export class PrismaService
  extends PrismaClient
  implements OnModuleInit, OnModuleDestroy
{
  constructor() {
    const pool = new Pool({
      connectionString: process.env.DATABASE_URL,
    });
    const adapter = new PrismaPg(pool);
    super({ adapter });
  }

  async onModuleInit() {
    await this.$connect();
    if (sessionMode) {
      const [check] = await this.$queryRaw<
        { ready: boolean }[]
      >`SELECT session_guard.ready() AS ready`;
      if (check?.ready !== true)
        throw new Error('Session database permission check failed');
    }
  }

  async onModuleDestroy() {
    await this.$disconnect();
  }
}
