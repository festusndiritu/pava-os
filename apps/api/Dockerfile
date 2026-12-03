# Build context is the repo root (compose.yaml sets it). Node is needed by the Nest/Prisma CLIs,
# Bun is what the project uses to install and to run the API.
FROM docker.io/library/node:24-slim
COPY --from=docker.io/oven/bun:1 /usr/local/bin/bun /usr/local/bin/bun
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY package.json bun.lock ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
RUN bun install --frozen-lockfile

COPY apps/api apps/api
WORKDIR /app/apps/api
RUN ln -s /usr/local/bin/bun /usr/local/bin/bunx
RUN DATABASE_URL=postgresql://x:x@localhost:5432/x bunx prisma generate && bunx nest build

ENV NODE_ENV=production
EXPOSE 4000
# Apply any pending migrations (a no-op once up to date), then start the API.
CMD ["sh", "-c", "bunx prisma migrate deploy && if [ -f dist/main.js ]; then exec bun dist/main.js; else exec bun dist/src/main.js; fi"]
