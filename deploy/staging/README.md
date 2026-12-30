# Target Firm LLC staging API

The [staging frontend](https://target-firm-staging.rwaq.app/memberships)
reads the public catalog through Next.js on a separate Cloudflare Worker.
The HTTPS origin is [api-staging.rwaq.app](https://api-staging.rwaq.app/health/ready).
Use the readiness path to verify database connectivity. The bare root path
returns 404 by design. The staging frontend uses the anonymous catalog only.

The [Phase 7E runbook](../../docs/AUTH0_PHASE_7E.md) covers a separate local
session rehearsal on loopback port 18087. Only its public preview publishes
a port. Keep the simulator, test certificates and disposable database
bootstrap out of the Lightsail deployment.

For the [Phase 7F browser rehearsal](../../docs/AUTH0_PHASE_7F.md), supply
`--browser <path-to-built-web-checkout>` to the session runner. The driver
uses a disposable Docker client and a separate loopback HTTPS listener.
The offline plan check cannot deploy or enable login.

## Deployment record

- Frankfurt `eu-central-1a`, instance `target-firm-api-staging`, Ubuntu 24.04,
  Lightsail `small_3_0`. The DNS-only A record points to the attached static
  IPv4 address `63.180.94.161`.
- Docker Compose project `target-stage` in `/opt/target-stage`. The first
  image `target-firm-api:stage-cada90e` includes local deployment changes
  on top of `cada90e`. Its Docker image ID is
  `sha256:5a4206fd315ca17cfc7b4b662e434d2b0ff978a79426f52718c8529ff159dc8e`.
- The first SSH connection used trust on first use because Lightsail supplied
  no host keys. The server private address matched AWS. The pinned Ed25519
  fingerprint is `SHA256:L1xY9yvQBHVDi+itodRBlR2ND0tkWEvZRA6DqKBQJnM`.
- The initial check found 29 applied migrations, zero users, 19 roles,
  150 permissions and 401 mappings. All 15 HTTPS smoke checks passed after
  public SSH was closed, both by hostname and directly against the static
  IP with the same TLS hostname.

## Boundary

- The gateway forwards GET, HEAD and OPTIONS for the two health probes, the
  tier list, numeric tier details, tier services, individual service quotas,
  and three specialization lists. It also forwards `/users/me` for
  the anonymous 401 check. It removes cookies and authorization headers.
  Every other route or method returns 404. The web origin for CORS is
  `https://target-firm.rwaq.app`. The staging Worker uses server-side requests
  and does not need browser CORS or a public proxy.
- The API and PostgreSQL have internal networks only. Caddy alone publishes
  ports. The API has a placeholder client ID and no management credentials.
  Scheduled jobs and WhatsApp are off. No payment, mail or storage credentials
  are needed. Do not supply a development or production environment file.
- The database is dedicated to this preview. The migration container runs
  Prisma and initializes the authorization catalog with no account assignments.
  The API login can select only the four catalog tables. Catalog responses
  start empty. Use only the explicit synthetic fixture below. This single server has no failover.
- Real sign-in, provider data and mutations require a separate review of
  the gateway, outgoing network access, tenant, client IDs and DB grants.
  Never switch the runtime connection to the migration login.

## Rehearse on a local Docker engine

Use Linux containers and Node 22. Run from the repository root.
The initialization command creates a **new** ignored file and refuses to
overwrite it. Keep it with its database volume across restarts.

```powershell
New-Item -ItemType Directory -Force .tmp | Out-Null
node -e "const rand=()=>require('crypto').randomBytes(32).toString('hex'); require('fs').writeFileSync('.tmp/stage-check.env',['STAGING_IMAGE=target-firm-api:stage-local','POSTGRES_PASSWORD='+rand(),'APP_PASSWORD='+rand()].join('\n'),{flag:'wx'})"
docker build --platform linux/amd64 -t target-firm-api:stage-local -f deploy/staging/Dockerfile .
docker compose -p target-stage-check --env-file .tmp/stage-check.env -f deploy/staging/compose.yaml up -d --wait
node deploy/staging/smoke.mjs
```

For later builds use the tag already selected in `STAGING_IMAGE`. To stop
without removing the isolated volume, run the same Compose command with
`down` in place of `up -d --wait`. Avoid printing resolved Compose configuration,
which contains connection strings.

## Frankfurt Lightsail rollout

1. Check `aws sts get-caller-identity --profile business-mind`. Confirm the
   Frankfurt region, available instance name and Linux IPv4 bundle price.
   Check for a dedicated record or conflicting route on the exact hostname.
   Leave the wildcard and all existing records alone.
2. Use a dedicated x86-64 Ubuntu Lightsail instance and an attached static IPv4.
   Restrict SSH to the operator's current IPv4 /32 at the host and Lightsail
   firewalls during deployment. Publish only TCP 80 and 443 for Caddy.
   Keep the DB and API ports closed. Install Docker Engine, Compose v2.24.4
   or newer and OpenSSL. Use temporary Lightsail SSH certificates and check
   the SSH host key against the saved pin. Stop on a changed key.
3. Transfer the tested image with `docker image save` over authenticated SSH.
   Verify the archive checksum before `docker image load`. Copy only
   `compose.yaml`, `compose.lightsail.yaml` and `Caddyfile` alongside it in
   a root-owned directory. Generate fresh credentials there once as root.
   Use the exact loaded image tag as the argument to the shell script below.

```sh
set -eu
umask 077
test ! -e .env
docker image inspect "${1:?supply the loaded image tag}" >/dev/null
admin=$(openssl rand -hex 32)
reader=$(openssl rand -hex 32)
(
  set -C
  printf 'STAGING_IMAGE=%s\nPOSTGRES_PASSWORD=%s\nAPP_PASSWORD=%s\n' "$1" "$admin" "$reader" > .env
)
unset admin reader
```

4. From that directory start the internal services first. Confirm API health,
   successful migrations and catalog counts before publishing DNS.

```sh
docker compose -p target-stage -f compose.yaml -f compose.lightsail.yaml config -q
docker compose -p target-stage -f compose.yaml -f compose.lightsail.yaml up -d --wait api
docker compose -p target-stage -f compose.yaml -f compose.lightsail.yaml logs --tail 5 migrate
```

5. Add only the new DNS-only A record for `api-staging.rwaq.app` pointing
   at the attached IP. Start the gateway and wait for a trusted certificate.

```sh
docker compose -p target-stage -f compose.yaml -f compose.lightsail.yaml up -d --wait gateway
```

6. From outside AWS run
   `node deploy/staging/smoke.mjs https://api-staging.rwaq.app`.
   Verify the HTTP redirect, HTTPS certificate and status checks before
   considering any web app changes. Keep the web app and live login unchanged
   during this deployment. Remove SSH from the Lightsail public firewall,
   verify only TCP 80 and 443 are open, and repeat the HTTPS tests.
   The Ubuntu firewall retains the operator /32 restriction behind the
   closed Lightsail firewall. For maintenance, use that same source address
   and reopen only that /32 temporarily. A changed operator address may
   require console recovery. Close public SSH again immediately afterwards.

## Phase 7A fixture and gateway

Use [preview.sql](preview.sql) only on the dedicated account-free staging
database. It inserts two synthetic plans, one consultation service, two
allowances and two practice areas in a single transaction. It refuses an
unrelated populated catalog. It is independent of migrations and API grants.

For a local rehearsal from the repository root in PowerShell, after startup:

```powershell
$OutputEncoding = [Text.UTF8Encoding]::new($false)
Get-Content -Raw -Encoding utf8 deploy/staging/preview.sql | docker compose -p target-stage-check --env-file .tmp/stage-check.env -f deploy/staging/compose.yaml exec -T db psql -X -v ON_ERROR_STOP=1 -U postgres -d target_staging
node deploy/staging/smoke.mjs http://127.0.0.1:18082 --demo
```

For the Frankfurt stack, validate the Caddyfile before reloading, import the
fixture through the DB container using the same psql flags, and verify with
`node deploy/staging/smoke.mjs https://api-staging.rwaq.app --demo`.
Keep the original gateway configuration for rollback. Reverting the gateway
alone leaves the sample tier list visible. To retire the demo, disconnect
the preview and restore a verified pre-demo database or use a fresh isolated
staging volume after reviewing any later data.

## AWS access handoff

The CLI profile is `business-mind`. Successful sign-in alone does not authorize
Lightsail. The deployment principal needs the following actions in
`eu-central-1`. For an IAM user with a permissions boundary, the identity
policy must grant them and the boundary must allow them. Preserve existing
restrictions. Prefer a dedicated staging deployment role if available.

| Purpose | Lightsail actions, each prefixed with `lightsail:` |
| --- | --- |
| Plan, inspect and verify | `GetRegions`, `GetBlueprints`, `GetBundles`, `GetInstance`, `GetInstancePortStates`, `GetStaticIp`, `GetOperation` |
| Initial provisioning only, with a short UTC expiration | `CreateInstances`, `AllocateStaticIp` |
| Attach only the staging IP to the staging instance | `AttachStaticIp` on both exact resource ARNs |
| Restrict inbound ports and use temporary SSH credentials | `PutInstancePublicPorts`, `GetInstanceAccessDetails` on the exact instance ARN |

Use the exact instance name `target-firm-api-staging` and static IP name
`target-firm-api-staging-ip`. The staging policy is `BusinessMindDevTargetStaging`.
After creation, replace the temporary provisioning statement with the two
resource-specific grants above. Validate policy changes with IAM Access
Analyzer. Keep the original `BusinessMindDevBoundaryRawaqAudit` policy
available for rollback. Some reads are region-wide. Have the account
administrator handle cleanup
of any unneeded allocation or instance if the deployment role lacks that
authority. This handoff does not require billing, IAM edit or DNS permissions
in AWS.

See [IAM permissions boundaries](https://docs.aws.amazon.com/IAM/latest/UserGuide/access_policies_boundaries.html)
and the [Lightsail action and resource reference](https://docs.aws.amazon.com/service-authorization/latest/reference/list_lightsail.html).

## Recovery

If validation fails, stop the gateway. Keep the database and certificate
volumes. Before later schema changes, back up the staging DB and verify
restoration. Roll back the image only when compatible with the schema.
When retiring the preview, remove only its dedicated record before releasing
the address. Track and explicitly retire the instance and address to end
their billing. Never remove an existing wildcard or shared web route.
