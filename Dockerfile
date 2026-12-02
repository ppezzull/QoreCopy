# Testnet only (qorechain-diana). One repo, two images: the daemon and the web app.
FROM node:26-bookworm-slim AS base
# Node 26 does not ship corepack. Install it, then pin pnpm.
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN npm install -g corepack && corepack enable && corepack prepare pnpm@10.33.2 --activate
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps ./apps
COPY packages ./packages
COPY config ./config
COPY scripts ./scripts
RUN pnpm install --frozen-lockfile

FROM base AS daemon
ENV NODE_ENV=production
ENV QORECOPY_BIND=0.0.0.0
ENV QORECOPY_FOLLOWS=/data/follows.json
EXPOSE 8787
CMD ["node", "apps/daemon/docker-entrypoint.mjs"]

FROM base AS web
RUN pnpm --filter @qorecopy/web build
ENV NODE_ENV=production
EXPOSE 3000
CMD ["pnpm", "--filter", "@qorecopy/web", "start"]
