import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { configuration } from './health.cjs';
import { template } from './stack.mjs';
import { plan } from './plan.mjs';
import { estimate } from './cost.mjs';

const sample = JSON.parse(
  readFileSync(new URL('plan.example.json', import.meta.url), 'utf8'),
);
const env = {
  NODE_ENV: 'production',
  AWS_REGION: 'eu-central-1',
  TARGET_DEPLOYMENT_MODE: 'production-health',
  PG_DATABASE: 'target_production',
  PG_USER: 'production_health',
  PG_HOST:
    'target-production-sample01.abcdef123.eu-central-1.rds.amazonaws.com',
  DB_GENERATION: sample.parameters.Generation,
  HEALTH_PASSWORD: 'a'.repeat(48),
};
test('production health configuration is explicit and independent of the SDK', () => {
  const cfg = configuration(env);
  assert.equal(cfg.user, 'production_health');
  assert.equal(cfg.max, 3);
  for (const key of Object.keys(env))
    assert.throws(() => configuration({ ...env, [key]: undefined }));
  for (const extra of [
    { AWS_REGION: 'us-west-2' },
    { TARGET_DEPLOYMENT_MODE: 'local-isolated' },
    { PG_DATABASE: 'target_staging' },
    { PG_USER: 'production_owner' },
    { PG_HOST: '127.0.0.1' },
    { PG_HOST: env.PG_HOST.replace('sample01', 'staging') },
    { PG_HOST: env.PG_HOST + '.invalid' },
    { PG_HOST: env.PG_HOST.replace('eu-central-1', 'us-west-2') },
    { PGSSLMODE: 'disable' },
    { NODE_TLS_REJECT_UNAUTHORIZED: '0' },
    { DATABASE_URL: 'postgresql://localhost' },
    { FEATURE_ACCOUNT_LOGIN: 'false' },
    { SESSION_BFF_KEY: 'test' },
    { TARGET_SESSION_MODE: 'isolated' },
    { AUTH0_DOMAIN: 'issuer.invalid' },
    { LOCAL_OTP_SECRET: 'a' },
    { SCHEDULED_JOBS_ENABLED: 'true' },
    { PAYMOB_API_KEY: 'x' },
    { PUBLIC_CATALOG_PREVIEW: 'true' },
  ])
    assert.throws(() => configuration({ ...env, ...extra }));
});
const foundation = template('foundation'),
  health = template('health'),
  r = health.Resources;
const byType = (type) =>
  Object.values(r)
    .filter((x) => x.Type === 'AWS::' + type)
    .map((x) => x.Properties);
test('foundation contains neither a listener nor a runtime and survives promotion unchanged', () => {
  assert.throws(() => template('live'));
  for (const [key, value] of Object.entries(foundation.Resources))
    assert.deepEqual(value, r[key]);
  assert.ok(
    !foundation.Resources.HealthService && !foundation.Resources.Balancer,
  );
  assert.deepEqual(Object.keys(foundation.Outputs).sort(), [
    'DatabaseHost',
    'RepositoryUri',
  ]);
  assert.equal(r.Postgres.Properties.BackupRetentionPeriod, 35);
  assert.equal(r.Postgres.Properties.DBName, 'target_production');
  assert.equal(r.Postgres.Properties.StorageEncrypted, true);
  assert.equal(r.Postgres.Properties.MultiAZ, true);
  assert.equal(r.Postgres.Properties.PubliclyAccessible, false);
  assert.equal(r.Postgres.UpdateReplacePolicy, 'Retain');
});
test('no public database or task route, SSH, NAT, staging link or alternate ingress', () => {
  assert.equal(byType('EC2::Subnet').length, 6);
  for (const sub of byType('EC2::Subnet'))
    assert.equal(sub.MapPublicIpOnLaunch, false);
  assert.equal(byType('EC2::NatGateway').length, 0);
  assert.equal(byType('EC2::VPCPeeringConnection').length, 0);
  assert.deepEqual(
    byType('EC2::Route').map((x) => x.RouteTableId.Ref),
    ['PublicRoutes'],
  );
  assert.equal(
    byType('EC2::VPCEndpoint').filter((x) => x.VpcEndpointType === 'Interface')
      .length,
    4,
  );
  assert.deepEqual(
    byType('EC2::SecurityGroupIngress').map((x) => [
      x.FromPort,
      x.SourceSecurityGroupId?.Ref ?? x.CidrIp,
    ]),
    [
      [5432, 'TaskSG'],
      [443, 'TaskSG'],
      [443, '0.0.0.0/0'],
      [3000, 'EdgeSG'],
    ],
  );
  for (const group of byType('EC2::SecurityGroup'))
    assert.ok(group.SecurityGroupEgress.every((x) => x.CidrIp !== '0.0.0.0/0'));
});
test('one verified listener, one liveness route and no DNS or business activation', () => {
  const [listener] = byType('ElasticLoadBalancingV2::Listener');
  assert.equal(listener.MutualAuthentication.Mode, 'verify');
  assert.equal(
    listener.MutualAuthentication.IgnoreClientCertificateExpiry,
    false,
  );
  assert.equal(
    listener.DefaultActions[0].FixedResponseConfig.StatusCode,
    '404',
  );
  const rules = byType('ElasticLoadBalancingV2::ListenerRule');
  assert.equal(rules.length, 1);
  assert.deepEqual(
    rules[0].Conditions.map(
      (c) => c.Values ?? c.HttpRequestMethodConfig.Values,
    ),
    [['api.target-firm.rwaq.app'], ['/infra/live'], ['GET']],
  );
  assert.equal(byType('Route53::RecordSet').length, 0);
  assert.equal(r.Targets.Properties.HealthCheckPath, '/infra/ready');
  assert.doesNotMatch(
    JSON.stringify(health),
    /AUTH0_|FEATURE_|SESSION_BFF|target_staging|\.invalid/,
  );
});
test('no application IAM role, only the health credential and a pinned non-root image', () => {
  const definition = r.Definition.Properties;
  assert.equal(definition.TaskRoleArn, undefined);
  const [container] = definition.ContainerDefinitions;
  assert.equal(container.ReadonlyRootFilesystem, true);
  assert.equal(container.User, '1000');
  assert.match(container.Image['Fn::Sub'], /@\$\{ImageDigest\}$/);
  assert.deepEqual(container.Secrets, [
    { Name: 'HEALTH_PASSWORD', ValueFrom: { Ref: 'HealthSecret' } },
  ]);
  const statements =
    r.Execution.Properties.Policies[0].PolicyDocument.Statement;
  assert.deepEqual(
    statements.filter((s) => s.Resource === '*').map((s) => s.Action),
    ['ecr:GetAuthorizationToken'],
  );
  assert.deepEqual(
    statements.find((s) => s.Action === 'secretsmanager:GetSecretValue')
      .Resource,
    { Ref: 'HealthSecret' },
  );
  assert.equal(
    r.HealthService.Properties.DeploymentConfiguration.DeploymentCircuitBreaker
      .Rollback,
    true,
  );
});
test('offline plan restricts account, region, parameters and rollback, never approves a deployment', () => {
  assert.equal(plan(sample).deploymentApproved, false);
  assert.equal(plan(sample).loginEnabled, false);
  for (const change of [
    { ProductionAccount: '111111111111' },
    { DatabaseSuffix: 'staging01' },
    { Feature: 'on' },
    { Password: 'secret' },
    { ImageDigest: 'latest' },
    {
      Certificate: sample.parameters.Certificate.replace(
        'eu-central-1',
        'us-east-1',
      ),
    },
  ]) {
    assert.throws(() =>
      plan({ ...sample, parameters: { ...sample.parameters, ...change } }),
    );
  }
  assert.throws(() => plan({ ...sample, phase: 'rollback' }));
  const previousDigest = 'sha256:' + 'b'.repeat(64);
  const rollback = plan({ ...sample, phase: 'rollback', previousDigest });
  assert.equal(
    rollback.changeSetParameters.find((p) => p.ParameterKey === 'ImageDigest')
      .ParameterValue,
    previousDigest,
  );
  assert.throws(() =>
    plan({ ...sample, previousDigest: sample.parameters.ImageDigest }),
  );
  const { ProductionAccount, S3PrefixList, DatabaseSuffix, AlertTopic } =
    sample.parameters;
  assert.equal(
    plan({
      phase: 'foundation',
      parameters: {
        ProductionAccount,
        S3PrefixList,
        DatabaseSuffix,
        AlertTopic,
      },
    }).deploymentApproved,
    false,
  );
});
test('pricing matches deployed quantities, includes both AZs, and excludes double-counting', () => {
  const cost = estimate();
  const units = Object.fromEntries(cost.items.map((i) => [i.name, i.qty]));
  assert.equal(units.endpoint, 730 * 2 * 4);
  assert.equal(units.cpu, 730);
  assert.equal(units.memory, 1460);
  assert.equal(units.alarm, byType('CloudWatch::Alarm').length);
  assert.equal(estimate('foundation').monthlyUSD, '133.42');
  assert.equal(cost.monthlyUSD, '207.06');
  assert.equal(cost.annualUSD, '2484.76');
  assert.throws(() => estimate('other'));
});
