# PROD-03A · Target firm LLC production rehearsal

**Local review only, 30 December 2026.** These tools render deployment artifacts, build a separate health image and exercise scratch PostgreSQL databases. Nothing here calls an AWS control plane. No DNS, Auth0, live Worker, staging deployment, production role or login change is part of this step. Keep PROD-03B and Phase 7I open.

See [PROD-03A.1 infrastructure profiles](PROFILES.md) for the cost comparison, ARM64 builds, local performance results and remaining decision gates. The sequence and resource counts below describe the default `original` profile. No alternative has been selected.

## Deployment sequence for review

The [CloudFormation generator](stack.mjs) produces two revisions of **one** proposed Frankfurt stack. The revisions share identical definitions for all 38 foundation resources. The health revision adds 12 resources. Never install them as two independent stacks or use the foundation revision to roll back a service.

| Revision | What it would create after separate approval |
| --- | --- |
| foundation | Dedicated VPC across two zones. Separate edge, task and database subnets. Only the edge route table has an internet route. Four interface endpoints in both zones plus an S3 gateway endpoint for ECR image layers. No NAT, SSH or VPC peering. Retained immutable ECR repository, logs, health secret, RDS-managed admin credential, three alarms and private, encrypted PostgreSQL 16 with a synchronous standby. |
| health | HTTPS load balancer with client certificate verification, an ECS agent role with scoped secrets access, two private Fargate tasks, a fourth alarm and rolling deployment rollback. The host `api.target-firm.rwaq.app` is a proposed listener condition. No DNS record is created. |

The health container has a separate Nest composition root. It starts as UID 1000 with a read-only filesystem and no task IAM role. It never loads AppModule. It has no Auth0, storage, OTP, payment, mail, scheduled job or business controller configuration. It rejects staging hostnames, incompatible modes, feature flags and alternative database settings. PostgreSQL connections require the pinned regional RDS CA and hostname verification. Each task allows at most three pooled connections.

Only the procedure below is supported in this phase.

1. Render the plans locally. Review the input parameters from [the fictitious example](plan.example.json). The account number, image, certificate, trust store, topic, prefix list and generation there are placeholders. Never supply a password or token. The foundation plan uses only ProductionAccount, S3PrefixList, DatabaseSuffix and AlertTopic under parameters and has no previousDigest.
2. For PROD-03B, confirm the dedicated AWS account, IAM boundaries, zone availability, subnet address range, budget, resource quotas, confirmed alert subscribers and regional S3 prefix list. Obtain an approved, production-only CA trust store with rotation and revocation procedures and a matching ACM certificate. Check ARN ownership. Plan rendering validates syntax and account consistency only. Run account-aware change set validation before provisioning.
3. Review the foundation change set, deletion protection and retention policies. The stack issues no bootstrap credentials to application tasks. Build and scan the reviewed image, publish only after approval and capture the ECR digest. Review retained resources separately on retirement to avoid continuing charges.
4. Use a time-limited, isolated migration runner with its own security group, task identity and secret access. Its temporary database ingress must be reviewed, removed and checked after bootstrap. The health task security group and execution role are unsuitable for administration. Validate RDS privileges, ownership and role switching first. The scratch test uses local PostgreSQL administrative rights.
5. On an empty dedicated `target_production` database, run [roles.sql](roles.sql) with stop-on-error. Make only the migrator login temporary. Apply the reviewed Prisma migrations as production_migrator with effective production_owner and reconcile the authorization catalog using [applyCatalog](../../prisma/authorization-catalog.ts) in a serializable transaction. Verify no users or assignments. Apply [boundary.sql](boundary.sql) as production_owner and capture the nonsecret generation. Shut down migration connections and disable the migrator login. Keep all six reserved business roles and the owner without logins. Never run fixture.sql, rehearsal code or the staging bootstrap on RDS.
6. Bind the generated health secret to production_health using the restricted bootstrap process, without logging it. Grant only connection, schema usage and marker reads. Verify [ready.sql](ready.sql) using the runtime identity and generation, including RDS system schemas. The generated secret alone does not configure a PostgreSQL role. Rotate both together. Do not weaken readiness to work around unexpected privileges.
7. Review the health change set against the existing foundation. Record the immutable image digest, source revision, checksums and previous healthy digest. The first deployment has no prior revision. Keep ingress closed until migration and recovery evidence is reviewed. For a future rollback, render the rollback phase with the current parameters and previousDigest. Review the resulting image-only change. A first-deployment failure requires closing ingress and stopping tasks. Never reverse schema changes automatically.
8. With the private origin tested, check a DNS-only mTLS connection from an isolated client. The network address of the load balancer is publicly routable. Its HTTPS listener requires a valid client certificate and forwards only GET on `/infra/live` for the approved host. Internal target checks use `/infra/ready`. The listener defaults to 404. The task independently denies every business route. TLS terminates at the load balancer and the restricted target hop uses HTTP for non-sensitive health probes only. Revisit transport encryption and issuer egress before introducing authenticated traffic.
9. Confirm missing, expired, untrusted and revoked certificates fail on AWS. Exercise task replacement, actual failover, log privacy, credential rotation, rollback and recovery. The alarms cover storage, database CPU, connections and healthy target count. Test notifications and add certificate-expiry, backup, deployment and budget monitoring in PROD-03B. Login and sessions require the later authorization phases.

## Repeat the local checks

Use the repository root, Node 22, installed dependencies, generated Prisma Client, PostgreSQL 16 command-line tools, Docker and PowerShell 7. The rehearsal accepts no target database. Its random credentials and backup stay local. Two temporary clusters listen on loopback only. The migration and recovery tools work exclusively with these clusters.

```powershell
New-Item -ItemType Directory -Force .tmp | Out-Null
$env:PG_BIN = 'C:\Program Files\PostgreSQL\16\bin'
node deploy/production/production.test.mjs
node --require ts-node/register/transpile-only deploy/production/rehearse.cjs
node deploy/production/stack.mjs foundation > .tmp/prod03-foundation.json
node deploy/production/stack.mjs health > .tmp/prod03-health.json
node deploy/production/plan.mjs deploy/production/plan.example.json > .tmp/prod03-plan.json
uvx --from cfn-lint==1.64.0 cfn-lint -r eu-central-1 -t .tmp/prod03-foundation.json .tmp/prod03-health.json
$guard = '.tmp\prod03-guard\cfn-guard-v3-windows-latest\cfn-guard.exe'
& $guard validate --data .tmp/prod03-foundation.json --rules deploy/production/production.guard --show-summary all
& $guard validate --data .tmp/prod03-health.json --rules deploy/production/production.guard --show-summary all
uv run --isolated --with guardpycfn==0.1.0 python deploy/production/guard.py
docker build -t target-firm:prod03a-local -f deploy/production/Dockerfile .
node deploy/production/cost.mjs
```

The isolated [Guard 3.4.0 release](https://github.com/aws-cloudformation/cloudformation-guard/releases/tag/3.4.0) used the Windows archive with SHA-256 `a476aaabd902ca4dde057edbf729f9bc6b114fb65114c123e99cdb0f3820416f`. It is ignored by Git. On other machines substitute the installed binary. Guard checks the project rules in production.guard, with a separate Python binding for negative cases. This is not an AWS certification or account-aware validation.

## Restore and access quarantine

- Keep the source untouched. Restore to a new isolated destination, verify the account and destination resource ID and block all traffic and side effects. RDS restores require a separate cutover decision. Do not relabel an existing database to pass the bootstrap check.
- Disable all application logins, terminate connections, rotate credentials and confirm production_health is NOLOGIN. Compare the migration ledger, authorization catalog, object ownership, grant inventory and backed-up generation against independent records. Reject unknown enrollment or mutation schemas. Expand recovery coverage before enabling these features.
- On the isolated restore only, start a transaction as production_owner. Set `recovery.source_generation` transaction-locally using a bound value from the approved restore record. Run [recover.sql](recover.sql). Check the new generation, epoch increments, session events, revoked application sessions, empty credentials and login transactions, cleared legacy sessions, cancelled challenges and cleared OTPs. Roll back if any check fails. Commit once. An old generation cannot be replayed.
- Rotate the runtime secret and update the expected generation before allowing health probes. Reject old passwords and prior session state. Reconcile identity and entitlement changes since the restore point before allowing any account traffic. Keep provider logins disabled until separate verification. Do not discard the source or resume writes automatically.
- Target at most 15 minutes of lost writes, two hours to recover and 15 minutes for an application rollback. Measure monthly with realistic volumes in PROD-03B. A small logical dump rehearsal cannot measure managed point-in-time restore or standby failover. [AWS restoration guidance](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/USER_PIT.html)

## Local evidence

Both templates passed cfn-lint and all applicable project Guard rules. Foundation omitted the two health-only rules. Deliberately invalid documents failed eight negative controls. The seven Node regression tests covered invalid configuration, topology, certificate policy, workload identity, rollback and costs. The read-only Docker smoke test used no network and verified startup refusal with simulator configuration.

Native PostgreSQL applied 30 migrations and verified 19 roles, 150 permissions, 401 mappings and zero user assignments before test data. Health access denied reads of customer data, writes, temporary tables and role switching. Extra column, sequence, schema and role privileges caused 503. The isolated listener denied all 406 registered application handlers plus metrics. The second cluster passed the wrong-generation, rollback, restore, session cleanup, credential replacement and unchanged-source checks.

See [Frankfurt pricing and assumptions](COSTS.md) and the [audit checklist](../../docs/AUDIT_FINDINGS_AND_FIXES.md).
