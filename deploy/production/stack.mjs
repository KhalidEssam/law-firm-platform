// Offline CloudFormation synthesis. No AWS SDK, network access, deployment or credentials.
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

import { profile } from './profiles.mjs';
export const capacity = profile();
const ref = (Ref) => ({ Ref });
const attr = (id, key) => ({ 'Fn::GetAtt': [id, key] });
const sub = (value) => ({ 'Fn::Sub': value });
const retained = { DeletionPolicy: 'Retain', UpdateReplacePolicy: 'Retain' };
const why = (why, ...must) => ({
  Metadata: { 'com.aws.cloudformation.Context': { why, must } },
});
const param = (Description, AllowedPattern) => ({
  Type: 'String',
  Description,
  AllowedPattern,
});
export function template(phase = 'foundation', name = 'original') {
  const capacity = profile(name);
  if (!['foundation', 'health'].includes(phase))
    throw new Error('Expected foundation or health');
  const resources = {};
  const add = (id, Type, Properties, options = {}) => {
    resources[id] = { Type: 'AWS::' + Type, ...options, Properties };
    return ref(id);
  };
  const parameters = {
    ProductionAccount: param(
      'Dedicated production account approved separately for 03B',
      '[0-9]{12}',
    ),
    S3PrefixList: param(
      'Frankfurt AWS-managed S3 prefix list for ECR layers',
      'pl-([a-f0-9]{8}|[a-f0-9]{17})',
    ),
    DatabaseSuffix: param(
      'Unique lower-case production identifier suffix',
      '[a-z0-9]{6,16}',
    ),
    AlertTopic: param(
      'Approved production SNS topic with confirmed subscribers',
      'arn:aws:sns:eu-central-1:[0-9]{12}:target-production-[a-zA-Z0-9_-]+',
    ),
  };
  if (capacity.publicTasks)
    parameters.ServicePrefixList = param(
      'Reviewed customer-managed regional IPv4 list for ECR API, registry, Logs and Secrets Manager. No internet-wide entries.',
      'pl-([a-f0-9]{8}|[a-f0-9]{17})',
    );
  const vpc = add(
    'Network',
    'EC2::VPC',
    {
      CidrBlock: '10.74.0.0/16',
      EnableDnsHostnames: true,
      EnableDnsSupport: true,
    },
    why(
      'Dedicated Frankfurt network with no staging links.',
      'No peering, NAT or route to staging.',
    ),
  );
  const igw = add('Gateway', 'EC2::InternetGateway', {});
  add('Attach', 'EC2::VPCGatewayAttachment', {
    VpcId: vpc,
    InternetGatewayId: igw,
  });
  const publicRoutes = add('PublicRoutes', 'EC2::RouteTable', { VpcId: vpc });
  add(
    'Internet',
    'EC2::Route',
    {
      RouteTableId: publicRoutes,
      GatewayId: igw,
      DestinationCidrBlock: '0.0.0.0/0',
    },
    { DependsOn: 'Attach' },
  );
  const appRoutes = add('TaskRoutes', 'EC2::RouteTable', { VpcId: vpc });
  if (capacity.publicTasks)
    add(
      'TaskInternet',
      'EC2::Route',
      {
        RouteTableId: appRoutes,
        GatewayId: igw,
        DestinationCidrBlock: '0.0.0.0/0',
      },
      {
        DependsOn: 'Attach',
        ...why(
          'Only the explicit cost profiles use routable task addresses.',
          'Retain load-balancer-only ingress and approved HTTPS prefix lists.',
        ),
      },
    );
  const dbRoutes = add('DatabaseRoutes', 'EC2::RouteTable', { VpcId: vpc });
  function subnets(kind, start, table) {
    return Array.from({ length: capacity.zones }, (_, i) => {
      const key = kind + i;
      const subnet = add(key, 'EC2::Subnet', {
        VpcId: vpc,
        CidrBlock: '10.74.' + (start + i) + '.0/24',
        MapPublicIpOnLaunch: false,
        AvailabilityZone: { 'Fn::Select': [i, { 'Fn::GetAZs': '' }] },
      });
      add(key + 'Routes', 'EC2::SubnetRouteTableAssociation', {
        RouteTableId: table,
        SubnetId: subnet,
      });
      return subnet;
    });
  }
  const edge = subnets('Edge', 1, publicRoutes),
    tasks = subnets('Tasks', 11, appRoutes),
    data = subnets('Data', 21, dbRoutes);
  const sg = (id, description, out) =>
    add(
      id,
      'EC2::SecurityGroup',
      { GroupDescription: description, VpcId: vpc, SecurityGroupEgress: out },
      { ...why(description, 'Never inherit unrestricted egress.') },
    );
  const tcp = (port) => ({ IpProtocol: 'tcp', FromPort: port, ToPort: port });
  const none = [{ ...tcp(1), CidrIp: '127.0.0.1/32' }]; // suppress EC2 default allow-all
  const database = sg('DatabaseSG', 'Isolated PostgreSQL', none);
  const endpoints = capacity.publicTasks
    ? null
    : sg('EndpointSG', 'Private AWS service endpoints', none);
  const task = sg('TaskSG', 'Health containers only', [
    { ...tcp(5432), DestinationSecurityGroupId: database },
    capacity.publicTasks
      ? { ...tcp(443), DestinationPrefixListId: ref('ServicePrefixList') }
      : { ...tcp(443), DestinationSecurityGroupId: endpoints },
    { ...tcp(443), DestinationPrefixListId: ref('S3PrefixList') },
  ]);
  const ingress = (id, GroupId, SourceSecurityGroupId, port) =>
    add(id, 'EC2::SecurityGroupIngress', {
      ...tcp(port),
      GroupId,
      SourceSecurityGroupId,
    });
  ingress('ToPostgres', database, task, 5432);
  if (!capacity.publicTasks) {
    ingress('ToAWS', endpoints, task, 443);
    for (const [id, service] of Object.entries({
      Registry: 'ecr.dkr',
      Images: 'ecr.api',
      Logs: 'logs',
      Secrets: 'secretsmanager',
    }))
      add(id + 'Endpoint', 'EC2::VPCEndpoint', {
        VpcId: vpc,
        ServiceName: 'com.amazonaws.eu-central-1.' + service,
        VpcEndpointType: 'Interface',
        SubnetIds: tasks,
        PrivateDnsEnabled: true,
        SecurityGroupIds: [endpoints],
      });
  }
  add('Layers', 'EC2::VPCEndpoint', {
    VpcId: vpc,
    ServiceName: 'com.amazonaws.eu-central-1.s3',
    VpcEndpointType: 'Gateway',
    RouteTableIds: [appRoutes],
    PolicyDocument: {
      Version: '2012-10-17',
      Statement: [
        {
          Effect: 'Allow',
          Principal: '*',
          Action: 's3:GetObject',
          Resource: 'arn:aws:s3:::prod-eu-central-1-starport-layer-bucket/*',
        },
      ],
    },
  });
  const group = add('DbSubnets', 'RDS::DBSubnetGroup', {
    DBSubnetGroupDescription: 'Database only',
    SubnetIds: data,
  });
  const settings = add('DbParameters', 'RDS::DBParameterGroup', {
    Description: 'TLS required',
    Family: 'postgres16',
    Parameters: { 'rds.force_ssl': '1' },
  });
  const db = add(
    'Postgres',
    'RDS::DBInstance',
    {
      DBInstanceIdentifier: sub('target-production-${DatabaseSuffix}'),
      DBName: 'target_production',
      Engine: 'postgres',
      EngineVersion: '16',
      EngineLifecycleSupport: 'open-source-rds-extended-support-disabled',
      DBInstanceClass: capacity.db,
      StorageType: 'gp3',
      AllocatedStorage: String(capacity.storage),
      MaxAllocatedStorage: capacity.maxStorage,
      MasterUsername: 'bootstrap_admin',
      ManageMasterUserPassword: true,
      StorageEncrypted: true,
      PubliclyAccessible: false,
      MultiAZ: capacity.multiAZ,
      DBSubnetGroupName: group,
      DBParameterGroupName: settings,
      VPCSecurityGroups: [database],
      BackupRetentionPeriod: 35,
      CopyTagsToSnapshot: true,
      DeletionProtection: true,
      AutoMinorVersionUpgrade: true,
      PreferredBackupWindow: '00:00-01:00',
      PreferredMaintenanceWindow: 'sun:02:00-sun:03:00',
    },
    {
      ...retained,
      ...why(
        'Keep independent customer data through stack replacement or removal.',
        'Never share the primary or master credentials with applications.',
        'A restore requires offline session invalidation.',
      ),
    },
  );
  const secret = add(
    'HealthSecret',
    'SecretsManager::Secret',
    {
      Description:
        'Only production_health, provision password in the isolated bootstrap job',
      GenerateSecretString: { ExcludePunctuation: true, PasswordLength: 48 },
    },
    {
      ...retained,
      ...why(
        'A separate principal can check the database boundary without reading customer data.',
        'Rotate the SQL password and task together.',
      ),
    },
  );
  const repo = add(
    'Repository',
    'ECR::Repository',
    {
      ImageScanningConfiguration: { ScanOnPush: true },
      ImageTagMutability: 'IMMUTABLE',
      EncryptionConfiguration: { EncryptionType: 'AES256' },
    },
    {
      ...retained,
      ...why(
        'Retain rollback artifacts.',
        'Only reviewed health image digests may run.',
      ),
    },
  );
  const logs = add(
    'RuntimeLogs',
    'Logs::LogGroup',
    { RetentionInDays: 30 },
    {
      ...retained,
      ...why(
        'Retain sanitized operational events for incident response.',
        'No credentials, personal information or request bodies.',
      ),
    },
  );
  function alarm(
    id,
    Namespace,
    MetricName,
    Dimensions,
    Threshold,
    ComparisonOperator,
    Statistic = 'Average',
  ) {
    add(id, 'CloudWatch::Alarm', {
      Namespace,
      MetricName,
      Dimensions,
      Threshold,
      ComparisonOperator,
      Statistic,
      Period: 300,
      EvaluationPeriods: 2,
      TreatMissingData: 'breaching',
      AlarmActions: [ref('AlertTopic')],
    });
  }
  const dbDim = [{ Name: 'DBInstanceIdentifier', Value: db }];
  alarm(
    'StorageLow',
    'AWS/RDS',
    'FreeStorageSpace',
    dbDim,
    5 * 1024 ** 3,
    'LessThanThreshold',
    'Minimum',
  );
  alarm(
    'DatabaseBusy',
    'AWS/RDS',
    'CPUUtilization',
    dbDim,
    80,
    'GreaterThanThreshold',
  );
  alarm(
    'ConnectionsHigh',
    'AWS/RDS',
    'DatabaseConnections',
    dbDim,
    capacity.dbSize === 'micro' ? 35 : 70,
    'GreaterThanThreshold',
    'Maximum',
  );
  const outputs = {
    RepositoryUri: { Value: attr('Repository', 'RepositoryUri') },
    DatabaseHost: { Value: attr('Postgres', 'Endpoint.Address') },
  };

  if (phase === 'health') {
    Object.assign(parameters, {
      ImageDigest: param('Approved ECR artifact', 'sha256:[0-9a-f]{64}'),
      Generation: param(
        'Current nonsecret deployment.boundary generation',
        '[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}',
      ),
      Certificate: param(
        'ACM certificate for api.target-firm.rwaq.app',
        'arn:aws:acm:eu-central-1:[0-9]{12}:certificate/[a-f0-9-]+',
      ),
      TrustStore: param(
        'Production-only ALB trust store ARN',
        'arn:aws:elasticloadbalancing:eu-central-1:[0-9]{12}:truststore/target-production-[a-zA-Z0-9-]+/[a-f0-9]+',
      ),
    });
    const albSG = sg(
      'EdgeSG',
      'Verified HTTPS ingress to isolated health probes',
      [{ ...tcp(3000), DestinationSecurityGroupId: task }],
    );
    add(
      'ToEdge',
      'EC2::SecurityGroupIngress',
      { ...tcp(443), GroupId: albSG, CidrIp: '0.0.0.0/0' },
      why(
        'Cloudflare outbound mTLS needs a routable DNS-only origin.',
        'Require certificate verification and fail closed.',
      ),
    );
    ingress('ToTask', task, albSG, 3000);
    const alb = add(
      'Balancer',
      'ElasticLoadBalancingV2::LoadBalancer',
      {
        Scheme: 'internet-facing',
        Type: 'application',
        Subnets: edge,
        SecurityGroups: [albSG],
        LoadBalancerAttributes: [
          {
            Key: 'routing.http.drop_invalid_header_fields.enabled',
            Value: 'true',
          },
        ],
      },
      {
        DependsOn: 'Attach',
        ...why(
          'Only the gateway accepts internet ingress.',
          capacity.publicTasks
            ? 'Routable task IPs require reviewed egress. Keep the database private.'
            : 'No task or database public IPs.',
        ),
      },
    );
    const targets = add('Targets', 'ElasticLoadBalancingV2::TargetGroup', {
      VpcId: vpc,
      Port: 3000,
      Protocol: 'HTTP',
      TargetType: 'ip',
      HealthCheckPath: '/infra/ready',
      Matcher: { HttpCode: '200' },
      HealthCheckIntervalSeconds: 20,
      HealthCheckTimeoutSeconds: 5,
      HealthyThresholdCount: 2,
      UnhealthyThresholdCount: 3,
    });
    const listener = add(
      'VerifiedTLS',
      'ElasticLoadBalancingV2::Listener',
      {
        LoadBalancerArn: alb,
        Protocol: 'HTTPS',
        Port: 443,
        Certificates: [{ CertificateArn: ref('Certificate') }],
        SslPolicy: 'ELBSecurityPolicy-TLS13-1-2-2021-06',
        MutualAuthentication: {
          Mode: 'verify',
          TrustStoreArn: ref('TrustStore'),
          IgnoreClientCertificateExpiry: false,
        },
        DefaultActions: [
          {
            Type: 'fixed-response',
            FixedResponseConfig: { StatusCode: '404' },
          },
        ],
      },
      why(
        'Allow a certificate-authenticated probe only.',
        'Do not attach browser session or wildcard routes.',
      ),
    );
    add('ProbeOnly', 'ElasticLoadBalancingV2::ListenerRule', {
      ListenerArn: listener,
      Priority: 1,
      Conditions: [
        { Field: 'host-header', Values: ['api.target-firm.rwaq.app'] },
        { Field: 'path-pattern', Values: ['/infra/live'] },
        {
          Field: 'http-request-method',
          HttpRequestMethodConfig: { Values: ['GET'] },
        },
      ],
      Actions: [{ Type: 'forward', TargetGroupArn: targets }],
    });
    const assume = {
      Version: '2012-10-17',
      Statement: [
        {
          Effect: 'Allow',
          Principal: { Service: 'ecs-tasks.amazonaws.com' },
          Action: 'sts:AssumeRole',
          Condition: {
            StringEquals: { 'aws:SourceAccount': ref('AWS::AccountId') },
            ArnLike: {
              'aws:SourceArn': sub(
                'arn:aws:ecs:eu-central-1:${AWS::AccountId}:*',
              ),
            },
          },
        },
      ],
    };
    const allow = (Action, Resource) => ({ Effect: 'Allow', Action, Resource });
    add(
      'Execution',
      'IAM::Role',
      {
        AssumeRolePolicyDocument: assume,
        Policies: [
          {
            PolicyName: 'HealthBoot',
            PolicyDocument: {
              Version: '2012-10-17',
              Statement: [
                allow('ecr:GetAuthorizationToken', '*'),
                allow(
                  [
                    'ecr:BatchCheckLayerAvailability',
                    'ecr:GetDownloadUrlForLayer',
                    'ecr:BatchGetImage',
                  ],
                  attr('Repository', 'Arn'),
                ),
                allow(
                  ['logs:CreateLogStream', 'logs:PutLogEvents'],
                  attr('RuntimeLogs', 'Arn'),
                ),
                allow('secretsmanager:GetSecretValue', secret),
              ],
            },
          },
        ],
      },
      why(
        'Only the ECS agent retrieves the startup secret.',
        'Never grant the task master access.',
      ),
    );
    const cluster = add('Cluster', 'ECS::Cluster', {});
    const environment = {
      NODE_ENV: 'production',
      TARGET_DEPLOYMENT_MODE: 'production-health',
      PG_DATABASE: 'target_production',
      PG_USER: 'production_health',
      PG_HOST: attr('Postgres', 'Endpoint.Address'),
      DB_GENERATION: ref('Generation'),
    };
    const taskDef = add(
      'Definition',
      'ECS::TaskDefinition',
      {
        Cpu: String(capacity.cpu),
        Memory: String(capacity.memory),
        RequiresCompatibilities: ['FARGATE'],
        NetworkMode: 'awsvpc',
        RuntimePlatform: {
          CpuArchitecture: capacity.architecture,
          OperatingSystemFamily: 'LINUX',
        },
        ExecutionRoleArn: attr('Execution', 'Arn'),
        ContainerDefinitions: [
          {
            Name: 'health',
            Image: sub('${Repository.RepositoryUri}@${ImageDigest}'),
            User: '1000',
            ReadonlyRootFilesystem: true,
            Essential: true,
            PortMappings: [{ ContainerPort: 3000 }],
            Environment: Object.entries(environment).map(([Name, Value]) => ({
              Name,
              Value,
            })),
            Secrets: [{ Name: 'HEALTH_PASSWORD', ValueFrom: secret }],
            LogConfiguration: {
              LogDriver: 'awslogs',
              Options: {
                'awslogs-group': logs,
                'awslogs-region': ref('AWS::Region'),
                'awslogs-stream-prefix': 'prod03',
              },
            },
          },
        ],
      },
      why(
        'Purpose-built probe omits business controllers and SDK clients.',
        'No task role, privileged mode, simulators or feature flags.',
      ),
    );
    add(
      'HealthService',
      'ECS::Service',
      {
        Cluster: cluster,
        TaskDefinition: taskDef,
        DesiredCount: capacity.tasks,
        LaunchType: 'FARGATE',
        PlatformVersion: '1.4.0',
        EnableExecuteCommand: false,
        HealthCheckGracePeriodSeconds: 60,
        DeploymentConfiguration: {
          MinimumHealthyPercent: 100,
          MaximumPercent: 200,
          DeploymentCircuitBreaker: { Enable: true, Rollback: true },
        },
        NetworkConfiguration: {
          AwsvpcConfiguration: {
            AssignPublicIp: capacity.publicTasks ? 'ENABLED' : 'DISABLED',
            SecurityGroups: [task],
            Subnets: tasks,
          },
        },
        LoadBalancers: [
          {
            TargetGroupArn: targets,
            ContainerName: 'health',
            ContainerPort: 3000,
          },
        ],
      },
      {
        DependsOn: [
          'ProbeOnly',
          'Layers',
          ...(capacity.publicTasks
            ? ['TaskInternet']
            : [
                'RegistryEndpoint',
                'ImagesEndpoint',
                'LogsEndpoint',
                'SecretsEndpoint',
              ]),
        ],
        ...why(
          'Rolling replacement must retain healthy capacity.',
          'Only after bootstrap and recovery verification.',
        ),
      },
    );
    const dim = [
      { Name: 'LoadBalancer', Value: attr('Balancer', 'LoadBalancerFullName') },
      { Name: 'TargetGroup', Value: attr('Targets', 'TargetGroupFullName') },
    ];
    alarm(
      'TargetsDown',
      'AWS/ApplicationELB',
      'HealthyHostCount',
      dim,
      2,
      'LessThanThreshold',
      'Minimum',
    );
    outputs.Gateway = { Value: attr('Balancer', 'DNSName') };
  }
  return {
    AWSTemplateFormatVersion: '2010-09-09',
    Description:
      'Target firm LLC PROD-03 ' +
      phase +
      ' in Frankfurt. Separate production account. Never update a health stack with the foundation plan.',
    Metadata: {
      Profile: name,
      Phase: phase,
      PilotOnly: !capacity.multiAZ,
      AWSToolsMetrics: { AWSAgentToolkit: 'aws-cloudformation@3' },
    },
    Parameters: parameters,
    Rules: {
      ...(capacity.publicTasks
        ? {
            DistinctDestinations: {
              Assertions: [
                {
                  Assert: {
                    'Fn::Not': [
                      {
                        'Fn::Equals': [
                          ref('ServicePrefixList'),
                          ref('S3PrefixList'),
                        ],
                      },
                    ],
                  },
                  AssertDescription:
                    'Independent approved egress lists required',
                },
              ],
            },
          }
        : {}),
      Scope: {
        Assertions: [
          {
            Assert: { 'Fn::Equals': [ref('AWS::Region'), 'eu-central-1'] },
            AssertDescription: 'Frankfurt only',
          },
          {
            Assert: {
              'Fn::Equals': [ref('AWS::AccountId'), ref('ProductionAccount')],
            },
            AssertDescription: 'Check approved production account',
          },
        ],
      },
    },
    Resources: resources,
    Outputs: outputs,
  };
}
if (
  process.argv[1] &&
  pathToFileURL(resolve(process.argv[1])).href === import.meta.url
) {
  if (![3, 4].includes(process.argv.length))
    throw new Error('Select foundation or health and optionally a profile');
  console.log(
    JSON.stringify(template(process.argv[2], process.argv[3]), null, 2),
  );
}
