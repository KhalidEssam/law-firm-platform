FROM node:22-bookworm-slim AS base
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./

FROM base AS build
RUN npm ci --no-audit --no-fund
COPY prisma ./prisma
COPY prisma.config.ts tsconfig.json tsconfig.build.json nest-cli.json ./
RUN ./node_modules/.bin/prisma generate
COPY application ./application
COPY src ./src
RUN npm run build && test -s dist/src/main.js
# Compile the reviewed catalog helper without running the local seed CLI.
RUN ./node_modules/.bin/tsc --target es2023 --module nodenext --skipLibCheck --esModuleInterop --outDir init prisma/authorization-catalog.ts
RUN npm prune --omit=dev --no-audit --no-fund

FROM base AS staging
ENV NODE_ENV=production PORT=3000 WHATSAPP_ENABLED=false AUTH0_ROLE_WRITES_ENABLED=false
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=build /app/init ./init
COPY --from=build /app/prisma/schema.prisma ./prisma/schema.prisma
COPY --from=build /app/prisma/migrations ./prisma/migrations
COPY --from=build /app/prisma.config.ts ./
COPY deploy/staging/catalog.cjs ./
USER node
HEALTHCHECK --interval=20s --timeout=5s --start-period=30s --retries=3 CMD ["node","-e","fetch('http://127.0.0.1:3000/health/ready').then(r=>r.json()).then(x=>process.exit(x.status==='ok' && x.database===true?0:1)).catch(()=>process.exit(1))"]
CMD ["node", "dist/src/main.js"]
