ARG NODE_MIRROR=""
# The runtime contains no application routes, migration fixtures or auth configuration.
FROM ${NODE_MIRROR}node:22-bookworm-slim@sha256:bb1bfa8eeb0ecbb463fc52f1b689d147b73f53cc57ab6cf0d22eb27504e27070 AS dependencies
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund
ARG TARGETARCH
RUN node -e "if (process.arch !== ({amd64:'x64',arm64:'arm64'})[process.env.TARGETARCH]) process.exit(1); require('@nestjs/core'); require('@prisma/adapter-pg'); require('pg')"
ADD --checksum=sha256:56a0cae044b6cc433971d964347401692a92ea0294e392753a3ebdaee54d8b84 https://truststore.pki.rds.amazonaws.com/eu-central-1/eu-central-1-bundle.pem /app/rds.pem
RUN chmod 444 /app/rds.pem

FROM ${NODE_MIRROR}node:22-bookworm-slim@sha256:bb1bfa8eeb0ecbb463fc52f1b689d147b73f53cc57ab6cf0d22eb27504e27070
WORKDIR /app
ENV NODE_ENV=production TARGET_DEPLOYMENT_MODE=production-health
COPY --from=dependencies /app/node_modules ./node_modules
COPY --from=dependencies /app/rds.pem ./
COPY deploy/production/health.cjs deploy/production/ready.sql ./
USER node
HEALTHCHECK --interval=30s --timeout=5s --retries=3 CMD ["node","-e","fetch('http://127.0.0.1:3000/infra/ready').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
ENTRYPOINT ["node","health.cjs"]
