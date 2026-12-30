# PROD-03A.1 · Frankfurt infrastructure profiles

**Local comparison, 31 December 2026.** Keep `original` as the default. No profile has deployment approval. PROD-03B owns AWS provisioning, hosted verification and the spending decision. Live login and Phase 7I remain unchanged.

## What the lower prices entail

Each health configuration runs two 1 GiB tasks in a two-zone VPC. Every database remains private with TLS, encryption, deletion protection, retention on replacement, 35 days of backups and 30 GiB gp3, expandable to 100 GiB. The health estimate already includes the foundation.

| Profile | Task CPU each | Task network | PostgreSQL db.t4g | Foundation USD/mo | Health USD/mo | Health USD/year |
| --- | --- | --- | --- | ---: | ---: | ---: |
| original | x86 0.50 | private | small, Multi-AZ | 133.42 | 207.06 | 2,484.76 |
| private | ARM64 0.25 | private | micro, Multi-AZ | 106.41 | 158.17 | 1,898.06 |
| balanced | ARM64 0.25 | routed | small, Multi-AZ | 63.34 | 122.35 | 1,468.22 |
| lean | ARM64 0.25 | routed | micro, Multi-AZ | 36.33 | 95.34 | 1,144.10 |
| budget | ARM64 0.25 | routed | micro, Single-AZ | 19.08 | 78.09 | 937.10 |

**Recommendation for review.** Start with `private` if the 1 GiB RDS pressure test passes. It preserves private task networking and a standby while saving about $49/month. If more database headroom is needed, keep the original configuration or evaluate `balanced` after the egress review. `lean` needs both reviews. Reserve `budget` for synthetic pilots only. Losing the standby saves just $17.25/month over `lean`. The pilot flag communicates intent to reviewers. It cannot enforce a data policy by itself.

### Cost assumptions

Use the [regional price files and baseline exclusions](COSTS.md). The [calculator](cost.mjs) checks 21 rates from seven pinned regional files, uses 730 hours per month and computes annual totals before rounding. No free tiers, tax, account credits, egress management, identity or future business traffic are assumed. These prices estimate health-only capacity.

- ARM64 compute at $0.03725 per vCPU-hour and $0.00409 per GiB-hour brings the two tasks to about $19.57/month, down from $41.45.
- Multi-AZ micro at $0.037/hour saves $27.01/month versus small. Single-AZ micro costs $0.019/hour and $0.137 per GiB-month of storage.
- Removing eight interface endpoint placements and their assumed traffic saves $70.13/month. Two extra public task addresses add $7.30/month. The net $62.83 saving depends on being able to operate the approved HTTPS allowlist. Reprice if a proxy, firewall, additional endpoints or other controls are needed.

## Network and rollout boundaries

- All profiles allow only the load balancer security group into task TCP 3000 and only the task group into database TCP 5432. The mTLS listener permits the designated host and GET `/infra/live`. The ALB uses `/infra/ready` internally. No task role, NAT, SSH, DNS record, login route or identity-provider egress is added.
- `original` and `private` keep tasks off the internet with interface endpoints for ECR API, ECR registry, CloudWatch Logs and Secrets Manager. Every profile uses an S3 gateway endpoint limited to ECR layers.
- Routed tasks have public IPv4 addresses and a route to the internet gateway. Their security group restricts HTTPS to the S3 list and a distinct, externally maintained `ServicePrefixList` for the regional services. Only the task subnets gain this additional route. Prefix lists restrict addresses. They cannot authenticate service identities. Shared addresses, changed DNS answers or missing ranges can cause exposure or startup failure.
- In PROD-03B, verify both list owners, region, entries, maximum entries against security group quotas, update ownership and rollback. Test allowed image pulls, secrets, logging, denied external destinations and direct task ingress. A syntactically valid ID proves none of this. Reject broad ranges and fall back to private networking if safe coverage cannot be maintained. See [VPC prefix lists](https://docs.aws.amazon.com/vpc/latest/userguide/managed-prefix-lists.html) and [Fargate networking](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/fargate-task-networking.html).
- Use the same named profile for foundation, health and digest rollback. Supply the optional top-level `profile` in a copy of [plan.example.json](plan.example.json) and add the distinct service list under `parameters` for routed profiles only. The [plan](plan.mjs) records template and file hashes, monthly cost, egress review, pilot status and disabled login and deployment. Check the manifest architecture and last known good digest against the same profile before approval. A profile switch requires separate change-set and database review.

## Local benchmark evidence

Docker Desktop on x86-64, 16 logical CPUs, about 15.5 GiB available. Both Linux images were built from the same pinned Node 22 index. The Docker Hub authentication endpoint was unavailable so the build used the public ECR mirror with the same digest. No images were pushed.

| Case | Startup CPU → measured per task | Slower ready (ms) | Ready req/s | p95 (ms) | Highest task MiB | DB peak MiB | SQL tx/s |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| original | 0.50 → 0.50 | 1,531 | 504.8 | 66.2 | 47 | 164 | 798 |
| control-small, x86 | 0.25 → 0.25 | 1,960 | 468.6 | 67.7 | 45 | 164 | 579 |
| control-micro, x86 | 0.25 → 0.25 | 1,735 | 502.1 | 66.4 | 45 | 151 | 777 |
| private, emulated | 2 → 0.25 | 5,985 | 69.2 | 202.2 | 191 | 152 | 573 |
| balanced, emulated | 2 → 0.25 | 7,239 | 71.8 | 194.9 | 193 | 164 | 541 |
| lean, emulated | 2 → 0.25 | 6,363 | 68.3 | 200.9 | 192 | 151 | 688 |
| budget, emulated | 2 → 0.25 | 6,681 | 71.4 | 197.4 | 192 | 151 | 668 |

**ARM cold start remains unverified.** On the emulated private profile, both tasks failed during TLS startup at 0.25 CPU. PostgreSQL logged connection resets. Increasing client polling time did not resolve it. The explicit `--warm-arm` option allows 2 CPUs per emulated task during startup and 40 warm-up requests. It then enforces and verifies 0.25 CPU before measuring. The image and two-second connection timeout remain unchanged. Run repeated native ARM cold starts at the actual limit, including fresh TLS connections after idle periods, before choosing any ARM profile.

[Benchmark runner](benchmark.cjs) uses separate internal networks with no published ports, read-only health containers and a temporary local certificate. The load client replaces Docker's periodic health check for the measurement. Each case restores an empty migrated PostgreSQL 16 catalog into a fresh native container with 2 CPUs, 60 connections and 1 GiB (micro) or 2 GiB (small) of memory. Swap is disabled. Eight clients issue 400 measured readiness requests. Checks cover HTTP success, denial of a session path and six TLS pool connections. The two x86 controls are available only in this runner.

A separate pgbench run creates 1,000 synthetic identities and executes 1,000 transactions with eight clients under a benchmark-only role. Each transaction looks up an identity, writes a login transaction and consumes it. The harness checks the totals. No real sign-in, session issuance or customer data is involved. Never run [workload.sql](workload.sql) or [transaction.sql](transaction.sql) on a shared database.

These are single short local samples. They cannot predict Graviton speed, full NestJS capacity, AWS networking, RDS burst credits, replication lag, failover or sustained database demand. Repeat with representative data, connection churn, memory pressure, migration load, backup and recovery and a rolling replacement on the approved infrastructure. Leave login disabled throughout.

## Reproduce locally

Use [the rehearsal prerequisites](README.md#repeat-the-local-checks), Linux Docker containers and a local `postgres:16-bookworm` image. Use PowerShell 7 from the repository root. The price directory is optional and holds the pinned regional JSON files. Omit the directory to compute estimates without checking source files.

```powershell
$env:PG_BIN = 'C:\Program Files\PostgreSQL\16\bin'
node --test deploy/production/production.test.mjs deploy/production/profiles.test.mjs
node deploy/production/cost.mjs .tmp/prod03-prices
node deploy/production/plan.mjs deploy/production/plan.example.json
node --require ts-node/register/transpile-only deploy/production/rehearse.cjs
uv run --isolated --with guardpycfn==0.1.0 python deploy/production/guard.py
$guard = '.tmp\prod03-guard\cfn-guard-v3-windows-latest\cfn-guard.exe'
foreach ($profile in 'original','private','balanced','lean','budget') {
  foreach ($phase in 'foundation','health') {
    $file = ".tmp/prod03a1-$profile-$phase.json"
    node deploy/production/stack.mjs $phase $profile > $file
    if ($LASTEXITCODE) { throw 'Render failed' }
    uvx --from cfn-lint==1.64.0 cfn-lint -r eu-central-1 -t $file
    if ($LASTEXITCODE) { throw 'Lint failed' }
    & $guard validate --rules deploy/production/production.guard --data $file --show-summary fail
    if ($LASTEXITCODE) { throw 'Guard failed' }
  }
}
foreach ($arch in 'amd64','arm64') {
  docker buildx build --load --platform "linux/$arch" --build-arg NODE_MIRROR=public.ecr.aws/docker/library/ -f deploy/production/Dockerfile -t "target-firm:prod03a1-$arch" .
  if ($LASTEXITCODE) { throw 'Image build failed' }
}
node --require ts-node/register/transpile-only deploy/production/benchmark.cjs original control-small control-micro
node --require ts-node/register/transpile-only deploy/production/benchmark.cjs --warm-arm private balanced lean budget
```

Omit `--warm-arm` for strict startup at the configured CPU limit. The benchmark defaults to all five profiles and both controls. It removes its disposable containers, networks and temporary certificates. Local image tags remain for repeat runs.
