# Dokan — self-hosted image (VPS / Coolify / Oracle Always Free).
#
# Two stages: deps+build run with the full toolchain, the runtime ships only the standalone
# server bundle. `next.config.ts` sets `output: 'standalone'`, so `.next/standalone` already
# contains the pruned node_modules the server imports.
#
# The app talks to Supabase over HTTPS (no DB driver, no local Postgres), so the image is
# stateless: env vars in, logs out. Works on amd64 and arm64 — the Oracle Ampere A1 shape is
# arm64, so nothing here may assume x86.

# ---------- deps ----------
FROM node:24-bookworm-slim AS deps
WORKDIR /app
# `npm ci` needs the lockfile only; copying it first keeps this layer cached across code edits.
COPY package.json package-lock.json ./
RUN npm ci

# ---------- build ----------
FROM node:24-bookworm-slim AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# NEXT_PUBLIC_* values are inlined into the client bundle here, so they must be present at build
# time — passing them at `docker run` is too late for anything the browser reads.
ARG NEXT_PUBLIC_SITE_URL
ARG NEXT_PUBLIC_SUPABASE_URL
ARG NEXT_PUBLIC_SUPABASE_ANON_KEY
ARG NEXT_PUBLIC_VAPID_PUBLIC_KEY
ARG NEXT_PUBLIC_SENTRY_DSN
ENV NEXT_PUBLIC_SITE_URL=$NEXT_PUBLIC_SITE_URL \
    NEXT_PUBLIC_SUPABASE_URL=$NEXT_PUBLIC_SUPABASE_URL \
    NEXT_PUBLIC_SUPABASE_ANON_KEY=$NEXT_PUBLIC_SUPABASE_ANON_KEY \
    NEXT_PUBLIC_VAPID_PUBLIC_KEY=$NEXT_PUBLIC_VAPID_PUBLIC_KEY \
    NEXT_PUBLIC_SENTRY_DSN=$NEXT_PUBLIC_SENTRY_DSN
RUN npm run build

# ---------- runtime ----------
FROM node:24-bookworm-slim AS runner
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0

# The Next server binds an unprivileged port and needs no writable app dir, so run as the
# image's own `node` user rather than root.
COPY --from=build --chown=node:node /app/public ./public
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static

USER node
EXPOSE 3000

# Same endpoint the platform health check uses; it reports env + database state.
HEALTHCHECK --interval=30s --timeout=10s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "server.js"]
