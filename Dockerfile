# syntax=docker/dockerfile:1.7
# Production images for the API, the storefront and the admin (Phase 10 step 10.3).
#   docker build --target api        -t matilda-api .
#   docker build --target storefront -t matilda-storefront .
#   docker build --target admin      -t matilda-admin .
# One image per app, built once and promoted from staging to production unchanged. No settings or
# secrets are baked in, except the API's internal address in the two web apps (API_INTERNAL_URL,
# build argument, default http://api:4000): Next.js fixes its forwarding rules at build time, so
# every environment reaches the API under the same internal name.
# Each server checks its settings when it starts and stops with a clear message if one is missing.

ARG NODE_IMAGE=node:24-bookworm-slim

# ---- everything installed and the shared packages built ----
FROM ${NODE_IMAGE} AS build
ENV CI=true NEXT_TELEMETRY_DISABLED=1
RUN corepack enable
WORKDIR /repo
COPY . .
RUN --mount=type=cache,id=pnpm,target=/root/.local/share/pnpm/store \
    pnpm install --frozen-lockfile
RUN pnpm build:packages

FROM build AS api-build
RUN pnpm --filter @matilda/api build

FROM build AS storefront-build
ARG API_INTERNAL_URL=http://api:4000
ENV NEXT_OUTPUT=standalone API_INTERNAL_URL=${API_INTERNAL_URL}
RUN pnpm --filter @matilda/storefront build

FROM build AS admin-build
ARG API_INTERNAL_URL=http://api:4000
ENV NEXT_OUTPUT=standalone API_INTERNAL_URL=${API_INTERNAL_URL}
RUN pnpm --filter @matilda/admin build

# ---- the API's production packages only (no build tools or test libraries) ----
FROM ${NODE_IMAGE} AS api-deps
ENV CI=true
RUN corepack enable
WORKDIR /repo
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/
COPY apps/admin/package.json apps/admin/
COPY apps/storefront/package.json apps/storefront/
COPY packages/api-client/package.json packages/api-client/
COPY packages/commerce/package.json packages/commerce/
COPY packages/config/package.json packages/config/
COPY packages/types/package.json packages/types/
COPY packages/ui/package.json packages/ui/
COPY packages/validation/package.json packages/validation/
RUN --mount=type=cache,id=pnpm,target=/root/.local/share/pnpm/store \
    pnpm install --frozen-lockfile --prod --filter "@matilda/api..."

# ---- API: the web server and its background jobs; migrations run as their own step ----
#   docker run ... matilda-api                                   (the API)
#   docker run ... matilda-api node node_modules/prisma/build/index.js migrate deploy
FROM ${NODE_IMAGE} AS api
ENV NODE_ENV=production HOST=0.0.0.0 PORT=4000 MEDIA_LOCAL_DIR=/data/media AUDIT_SEAL_DIR=/data/audit-seals
WORKDIR /repo
COPY --from=api-deps --chown=node:node /repo ./
COPY --from=api-build --chown=node:node /repo/packages/types/dist packages/types/dist
COPY --from=api-build --chown=node:node /repo/packages/validation/dist packages/validation/dist
COPY --from=api-build --chown=node:node /repo/apps/api/dist apps/api/dist
COPY --from=api-build --chown=node:node /repo/apps/api/prisma apps/api/prisma
COPY --from=api-build --chown=node:node /repo/apps/api/prisma.config.ts apps/api/
# Uploaded pictures until media moves to object storage: mount a persistent volume here.
# Nightly audit seals: a persistent volume too, copied off the server with the backups.
RUN mkdir -p /data/media /data/audit-seals && chown node:node /data/media /data/audit-seals
VOLUME ["/data/media", "/data/audit-seals"]
WORKDIR /repo/apps/api
USER node
EXPOSE 4000
HEALTHCHECK --interval=15s --timeout=5s --start-period=30s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||4000)+'/api/v1/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "dist/main.js"]

# ---- storefront ----
FROM ${NODE_IMAGE} AS storefront
ENV NODE_ENV=production HOSTNAME=0.0.0.0 PORT=3000 NEXT_TELEMETRY_DISABLED=1
WORKDIR /app
COPY --from=storefront-build --chown=node:node /repo/apps/storefront/.next/standalone ./
COPY --from=storefront-build --chown=node:node /repo/apps/storefront/.next/static apps/storefront/.next/static
COPY --from=storefront-build --chown=node:node /repo/apps/storefront/public apps/storefront/public
USER node
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "apps/storefront/server.js"]

# ---- admin ----
FROM ${NODE_IMAGE} AS admin
ENV NODE_ENV=production HOSTNAME=0.0.0.0 PORT=3001 NEXT_TELEMETRY_DISABLED=1
WORKDIR /app
COPY --from=admin-build --chown=node:node /repo/apps/admin/.next/standalone ./
COPY --from=admin-build --chown=node:node /repo/apps/admin/.next/static apps/admin/.next/static
USER node
EXPOSE 3001
HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3001)+'/api/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "apps/admin/server.js"]
