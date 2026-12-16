# syntax=docker.io/docker/dockerfile:1

FROM node:26-alpine AS base

# Install dependencies only when needed
FROM base AS deps
# https://github.com/nodejs/docker-node/tree/b4117f9333da4138b03a546ec926ef50a31506c3#nodealpine
RUN apk add --no-cache libc6-compat
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

# Build the app and the one-off jobs
FROM base AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .

# https://www.prisma.io/docs/orm/prisma-client/setup-and-configuration/generating-prisma-client
RUN npm exec prisma generate

# Version information, shown in the footer and the X-App-Version / X-App-Commit headers
ARG NEXT_PUBLIC_VERSION
ARG NEXT_PUBLIC_COMMIT_SHA
ARG NEXT_PUBLIC_BUILD_DATE
ENV NEXT_PUBLIC_VERSION=$NEXT_PUBLIC_VERSION
ENV NEXT_PUBLIC_COMMIT_SHA=$NEXT_PUBLIC_COMMIT_SHA
ENV NEXT_PUBLIC_BUILD_DATE=$NEXT_PUBLIC_BUILD_DATE
ENV NEXT_TELEMETRY_DISABLED=1

RUN if [ -z "$NEXT_PUBLIC_BUILD_DATE" ]; then export NEXT_PUBLIC_BUILD_DATE="$(date -u +"%Y-%m-%dT%H:%M:%SZ")"; fi; \
    npm run build

# One-off jobs ship in the same image as the app (twelve-factor XII), see README:
#   node dist/setup-db.cjs                     creates the indexes and fills in fields added since
#   node dist/import-xlsx.cjs <file.xlsx>      imports the original spreadsheet into an empty database
#   node dist/sync-teams.cjs                   scheduled: members' teams follow Keycloak groups
RUN npm run build:jobs

# Production image
FROM base AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1

# Run as a numeric, non-root UID:GID (65532) so Kubernetes `runAsNonRoot` can verify it.
RUN addgroup -S -g 65532 nodejs && adduser -S -u 65532 -G nodejs nextjs

# https://nextjs.org/docs/app/api-reference/config/next-config-js/output
# App files stay root-owned (read-only for the runtime user)
COPY --from=builder /app/.next/standalone ./
COPY --from=builder /app/.next/static ./.next/static
COPY --from=builder /app/dist ./dist

# The only directory the runtime user writes to
RUN mkdir -p .next/cache && chown 65532:65532 .next/cache

USER 65532:65532

EXPOSE 3000
ENV PORT=3000
ENV HOSTNAME="0.0.0.0"

CMD ["node", "server.js"]
