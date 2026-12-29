# Multi-stage single-container build for Cloud Run / AWS Lightsail (production-pruned, non-root)
# Base image pulled from AWS ECR Public mirror of the official Docker Hub node image
# (avoids Docker Hub rate limits / network blocks; identical image content).
FROM public.ecr.aws/docker/library/node:24-alpine AS builder

RUN npm i -g pnpm@12.18.0
WORKDIR /app

COPY package.json pnpm-workspace.yaml pnpm-lock.yaml tsconfig.base.json ./
COPY packages/core/package.json packages/core/
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/

RUN pnpm install --frozen-lockfile

COPY packages/core packages/core
COPY apps/server apps/server
COPY apps/web apps/web

RUN pnpm build
RUN pnpm --filter @ireport/server --prod deploy --legacy /prod/server

FROM public.ecr.aws/docker/library/node:24-alpine AS runner

RUN apk add --no-cache git
WORKDIR /app

ENV NODE_ENV=production
ENV PORT=8080
ENV STATIC_DIR=/app/web-dist

COPY --from=builder --chown=node:node /prod/server ./
COPY --from=builder --chown=node:node /app/apps/web/dist ./web-dist

USER node
EXPOSE 8080
CMD ["node", "dist/index.js"]
