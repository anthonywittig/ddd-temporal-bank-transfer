# One image for the workers and the client one-shots; docker-compose.yml
# picks what runs via command/entrypoint (npm run worker:banking, seed, ...).
# Built from the repo root (see build.context in docker-compose.yml); the
# root .dockerignore keeps node_modules and .git out of the build context.
#
# Debian (-slim), not Alpine: @temporalio/core-bridge ships a native binary
# built against glibc.
FROM node:22-slim
WORKDIR /app

# Dependency install is its own layer, so a rebuild after a code change
# doesn't re-download node_modules.
COPY package.json package-lock.json ./
RUN npm ci

COPY tsconfig.json ./
COPY src ./src
