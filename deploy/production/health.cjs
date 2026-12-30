// Standalone health-only Nest composition root. No AppModule, SDK, jobs or business controllers.
require('reflect-metadata');
const { Module } = require('@nestjs/common');
const { NestFactory } = require('@nestjs/core');
const { Pool } = require('pg');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const sql = readFileSync(join(__dirname, 'ready.sql'), 'utf8');
function configuration(env) {
  if (
    [
      'PG_HOST',
      'PG_DATABASE',
      'PG_USER',
      'HEALTH_PASSWORD',
      'DB_GENERATION',
    ].some((k) => typeof env[k] !== 'string') ||
    env.NODE_ENV !== 'production' ||
    env.AWS_REGION !== 'eu-central-1' ||
    env.TARGET_DEPLOYMENT_MODE !== 'production-health' ||
    env.PG_DATABASE !== 'target_production' ||
    env.PG_USER !== 'production_health' ||
    !/^target-production-[a-z0-9]{6,16}\.[a-z0-9]+\.eu-central-1\.rds\.amazonaws\.com$/.test(
      env.PG_HOST ?? '',
    ) ||
    /stag|preview|test|local|simulat|dev/i.test(env.PG_HOST.split('.')[0]) ||
    !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(
      env.DB_GENERATION ?? '',
    ) ||
    !/^[A-Za-z0-9]{48}$/.test(env.HEALTH_PASSWORD ?? '') ||
    Object.keys(env).some((k) =>
      /^(FEATURE_|TARGET_(?!DEPLOYMENT_MODE$)|AUTH0_|SESSION_|LOCAL_|DATABASE_URL|PG(?!_(HOST|USER|DATABASE)$)|CLOUDINARY_|STRIPE_|SMTP_|PAYMOB_|WHATSAPP_|SCHEDULED_JOBS|PUBLIC_CATALOG|NODE_TLS_REJECT_UNAUTHORIZED)/.test(
        k,
      ),
    )
  )
    throw new Error('Invalid production health environment');
  return {
    host: env.PG_HOST,
    database: env.PG_DATABASE,
    user: env.PG_USER,
    password: env.HEALTH_PASSWORD,
    port: 5432,
    max: 3,
    connectionTimeoutMillis: 2000,
    query_timeout: 2500,
    statement_timeout: 2000,
    options: '-c search_path=pg_catalog',
  };
}
async function ready(pool, generation) {
  try {
    return (await pool.query(sql, [generation])).rows[0]?.ready === true;
  } catch {
    return false;
  }
}
async function healthApp(pool, generation) {
  class HealthModule {}
  Module({})(HealthModule);
  const app = await NestFactory.create(HealthModule, {
    logger: false,
    bodyParser: false,
  });
  app.use(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (
      req.method !== 'GET' ||
      !['/infra/live', '/infra/ready'].includes(req.url)
    )
      return res.status(404).end();
    const ok = req.url === '/infra/live' || (await ready(pool, generation));
    res.status(ok ? 200 : 503).end(ok ? 'ok' : 'unavailable');
  });
  return app;
}
async function start() {
  const config = configuration(process.env);
  const pool = new Pool({
    ...config,
    ssl: { rejectUnauthorized: true, ca: readFileSync('/app/rds.pem', 'utf8') },
  });
  pool.on('error', () => console.error('Database connection lost'));
  if (!(await ready(pool, process.env.DB_GENERATION))) throw new Error();
  const app = await healthApp(pool, process.env.DB_GENERATION);
  await app.listen(3000, '0.0.0.0');
  process.once('SIGTERM', async () => {
    await app.close();
    await pool.end();
  });
}
if (require.main === module)
  start().catch(() => {
    console.error('Production readiness failed');
    process.exit(1);
  });
module.exports = { configuration, ready, healthApp };
