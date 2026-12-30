import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { profileNames, profile } from './profiles.mjs';
import { template } from './stack.mjs';
import { estimate } from './cost.mjs';
import { plan } from './plan.mjs';

const example = JSON.parse(
  readFileSync(new URL('plan.example.json', import.meta.url), 'utf8'),
);
const expected = {
  original: [
    'X86_64',
    512,
    'small',
    true,
    false,
    '133.42',
    '207.06',
    '2484.76',
  ],
  private: ['ARM64', 256, 'micro', true, false, '106.41', '158.17', '1898.06'],
  balanced: ['ARM64', 256, 'small', true, true, '63.34', '122.35', '1468.22'],
  lean: ['ARM64', 256, 'micro', true, true, '36.33', '95.34', '1144.10'],
  budget: ['ARM64', 256, 'micro', false, true, '19.08', '78.09', '937.10'],
};
test('default remains private, two-zone and x86. No custom capacity or ambiguous profile', () => {
  assert.deepEqual(template('health'), template('health', 'original'));
  assert.deepEqual(profileNames, Object.keys(expected));
  assert.equal(plan(example).profile, 'original');
  assert.throws(() => {
    profile('lean').tasks = 0;
  });
  for (const value of [
    null,
    0,
    '',
    'Balanced',
    '__proto__',
    'constructor',
    'balanced ',
    {},
    ['original'],
  ]) {
    assert.throws(() => profile(value));
    assert.throws(() => plan({ ...example, profile: value }));
    assert.throws(() => estimate('health', 730, value));
    assert.throws(() => template('foundation', value));
  }
});
for (const name of profileNames) {
  const [arch, cpu, size, ha, routed, foundation, monthly, annual] =
    expected[name];
  const template1 = template('foundation', name);
  const template2 = template('health', name);
  const r = template2.Resources;
  const props = (id) => r[id].Properties;
  const all = (type) =>
    Object.values(r)
      .filter((x) => x.Type === 'AWS::' + type)
      .map((x) => x.Properties);
  test(name + ' retains the complete foundation and database isolation', () => {
    for (const [key, value] of Object.entries(template1.Resources))
      assert.deepEqual(r[key], value, key);
    assert.equal(template2.Metadata.PilotOnly, !ha);
    assert.equal(template2.Metadata.Profile, name);
    assert.equal(props('Postgres').MultiAZ, ha);
    assert.equal(props('Postgres').DBInstanceClass, 'db.t4g.' + size);
    assert.equal(props('Postgres').BackupRetentionPeriod, 35);
    assert.equal(props('Postgres').PubliclyAccessible, false);
    assert.equal(props('Postgres').StorageEncrypted, true);
    assert.equal(props('Postgres').DeletionProtection, true);
    assert.deepEqual(props('Postgres').VPCSecurityGroups, [
      { Ref: 'DatabaseSG' },
    ]);
    assert.equal(props('DbParameters').Parameters['rds.force_ssl'], '1');
    for (const n of [0, 1]) {
      assert.equal(
        props('Data' + n + 'Routes').RouteTableId.Ref,
        'DatabaseRoutes',
      );
      assert.equal(
        props('Tasks' + n + 'Routes').RouteTableId.Ref,
        'TaskRoutes',
      );
    }
    assert.equal(all('EC2::Subnet').length, 6);
    assert.ok(all('EC2::Subnet').every((s) => !s.MapPublicIpOnLaunch));
    assert.deepEqual(
      all('EC2::Route').map((x) => x.RouteTableId.Ref),
      routed ? ['PublicRoutes', 'TaskRoutes'] : ['PublicRoutes'],
    );
    assert.equal(
      all('EC2::VPCEndpoint').filter((x) => x.VpcEndpointType === 'Interface')
        .length,
      routed ? 0 : 4,
    );
    assert.equal(all('EC2::NatGateway').length, 0);
    assert.equal(all('Route53::RecordSet').length, 0);
  });
  test(
    name +
      ' has ALB-only ingress, narrow egress and no implicit internet allow',
    () => {
      const common = [
        ['DatabaseSG', 'TaskSG', 5432],
        ['EdgeSG', '0.0.0.0/0', 443],
        ['TaskSG', 'EdgeSG', 3000],
      ];
      if (!routed) common.splice(1, 0, ['EndpointSG', 'TaskSG', 443]);
      assert.deepEqual(
        all('EC2::SecurityGroupIngress').map((x) => {
          assert.equal(x.IpProtocol, 'tcp');
          assert.equal(x.FromPort, x.ToPort);
          return [
            x.GroupId.Ref,
            x.SourceSecurityGroupId?.Ref ?? x.CidrIp,
            x.FromPort,
          ];
        }),
        common,
      );
      for (const sg of all('EC2::SecurityGroup')) {
        assert.equal(sg.SecurityGroupIngress, undefined);
        assert.ok(sg.SecurityGroupEgress.length);
        for (const rule of sg.SecurityGroupEgress) {
          assert.equal(rule.IpProtocol, 'tcp');
          assert.equal(rule.FromPort, rule.ToPort);
          assert.ok(
            !rule.CidrIpv6 && (!rule.CidrIp || rule.CidrIp === '127.0.0.1/32'),
          );
        }
      }
      assert.deepEqual(
        props('TaskSG').SecurityGroupEgress.map((s) => [
          s.ToPort,
          s.DestinationSecurityGroupId?.Ref ?? s.DestinationPrefixListId?.Ref,
        ]),
        [
          [5432, 'DatabaseSG'],
          [443, routed ? 'ServicePrefixList' : 'EndpointSG'],
          [443, 'S3PrefixList'],
        ],
      );
      assert.equal(
        props('Layers').PolicyDocument.Statement[0].Action,
        's3:GetObject',
      );
      assert.equal(props('VerifiedTLS').MutualAuthentication.Mode, 'verify');
      assert.equal(
        props('VerifiedTLS').DefaultActions[0].FixedResponseConfig.StatusCode,
        '404',
      );
      assert.equal(all('ElasticLoadBalancingV2::ListenerRule').length, 1);
      assert.deepEqual(props('ProbeOnly').Conditions[1].Values, [
        '/infra/live',
      ]);
      assert.equal(props('Targets').HealthCheckPath, '/infra/ready');
    },
  );
  test(
    name +
      ' aligns ARM64 image, task resource limits and cost with synthesized configuration',
    () => {
      const task = props('Definition');
      const svc = props('HealthService');
      assert.equal(task.RuntimePlatform.CpuArchitecture, arch);
      assert.equal(task.Cpu, String(cpu));
      assert.equal(task.Memory, '1024');
      assert.equal(svc.DesiredCount, 2);
      assert.equal(svc.PlatformVersion, '1.4.0');
      assert.equal(task.TaskRoleArn, undefined);
      assert.equal(task.ContainerDefinitions[0].ReadonlyRootFilesystem, true);
      assert.equal(
        svc.NetworkConfiguration.AwsvpcConfiguration.AssignPublicIp,
        routed ? 'ENABLED' : 'DISABLED',
      );
      assert.ok(r.HealthService.DependsOn.every((id) => r[id]));
      const cost = estimate('health', 730, name);
      const qty = Object.fromEntries(cost.items.map((x) => [x.name, x.qty]));
      assert.equal(qty.ipv4, 730 * (routed ? 4 : 2));
      assert.equal(qty.cpu, (730 * cpu * 2) / 1024);
      assert.equal(qty.endpoint, 730 * (routed ? 0 : 8));
      assert.equal(qty.traffic, routed ? 0 : 5);
      assert.equal(estimate('foundation', 730, name).monthlyUSD, foundation);
      assert.equal(cost.monthlyUSD, monthly);
      assert.equal(cost.annualUSD, annual);
    },
  );
  test(
    name +
      ' requires explicit profile settings and never grants rollout approval',
    () => {
      const parameters = {
        ...example.parameters,
        ...(routed ? { ServicePrefixList: 'pl-11111111' } : {}),
      };
      const input = { ...example, parameters, profile: name };
      const p = plan(input);
      const foundationPlan = plan({
        profile: name,
        phase: 'foundation',
        parameters: Object.fromEntries(
          Object.keys(template1.Parameters).map((k) => [k, parameters[k]]),
        ),
      });
      assert.equal(foundationPlan.monthlyUSD, foundation);
      assert.equal(foundationPlan.requiresEgressReview, routed);
      assert.notEqual(foundationPlan.templateSHA256, p.templateSHA256);
      for (const key of [
        'S3PrefixList',
        ...(routed ? ['ServicePrefixList'] : []),
      ]) {
        for (const value of [
          '0.0.0.0/0',
          'pl-a',
          'pl-123456789',
          'pl-01234567\n',
        ]) {
          assert.throws(() =>
            plan({ ...input, parameters: { ...parameters, [key]: value } }),
          );
        }
      }
      assert.equal(p.monthlyUSD, monthly);
      assert.equal(p.requiresEgressReview, routed);
      assert.equal(p.pilotOnly, !ha);
      assert.equal(p.deploymentApproved, false);
      assert.equal(p.loginEnabled, false);
      assert.throws(() =>
        plan({
          ...input,
          parameters: {
            ...parameters,
            ServicePrefixList: parameters.S3PrefixList,
          },
        }),
      );
      if (routed) assert.throws(() => plan({ ...example, profile: name }));
      const previousDigest = 'sha256:' + 'b'.repeat(64);
      const rollback = plan({ ...input, phase: 'rollback', previousDigest });
      assert.equal(rollback.templateSHA256, p.templateSHA256);
      assert.equal(
        rollback.changeSetParameters.find(
          (x) => x.ParameterKey === 'ImageDigest',
        ).ParameterValue,
        previousDigest,
      );
    },
  );
}
