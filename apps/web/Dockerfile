FROM docker.io/library/node:24-slim
COPY --from=docker.io/oven/bun:1 /usr/local/bin/bun /usr/local/bin/bun

WORKDIR /app
COPY package.json bun.lock ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
RUN bun install --frozen-lockfile

COPY apps/web apps/web
WORKDIR /app/apps/web

# NEXT_PUBLIC_* values are baked into the JavaScript at build time, so the API address must be given here.
# (The Google fonts in layout.tsx are also downloaded during this step, so the build needs internet.)
ARG NEXT_PUBLIC_API_URL
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL
# The commit this image is built from. Open tabs compare it to /version.json to offer a refresh after a deploy.
ARG NEXT_PUBLIC_BUILD_ID=dev
ENV NEXT_PUBLIC_BUILD_ID=$NEXT_PUBLIC_BUILD_ID
ENV NEXT_TELEMETRY_DISABLED=1
RUN bun run build

ENV NODE_ENV=production
EXPOSE 3000
CMD ["bun", "run", "start"]
