# syntax=docker/dockerfile:1

# -------------------------------------------------------------------
# Stage 1: Build dependencies & compile application
# -------------------------------------------------------------------
FROM node:22-bookworm-slim AS builder

WORKDIR /app

# Install native compilation dependencies for better-sqlite3
RUN apt-get update && apt-get install -y --no-install-recommends \
    python3 \
    make \
    g++ \
    && rm -rf /var/lib/apt/lists/*

# Copy package manifests first for optimal layer caching
COPY package*.json ./

# Install all dependencies including devDependencies needed to build
RUN npm ci

# Copy application source tree
COPY . .

# Build production SvelteKit bundle
RUN npm run build

# -------------------------------------------------------------------
# Stage 2: Production dependencies (clean without devDependencies)
# -------------------------------------------------------------------
FROM node:22-bookworm-slim AS prod-deps

WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends \
    python3 \
    make \
    g++ \
    && rm -rf /var/lib/apt/lists/*

COPY package*.json ./

RUN npm ci --omit=dev

# -------------------------------------------------------------------
# Stage 3: Minimal production runtime
# -------------------------------------------------------------------
FROM node:22-bookworm-slim AS runner

WORKDIR /app

ENV NODE_ENV=production \
    PORT=3000 \
    HOST=0.0.0.0 \
    DATABASE_URL=/app/data/omnix-storefront.db \
    IMAGE_STORAGE_DIR=/app/data/images \
    BACKUP_VAULT_DIR=/app/data/backup-vault

# Prepare persistent data directory with permissions for node user
RUN mkdir -p /app/data /app/data/images /app/data/backup-vault && chown -R node:node /app

# Copy production node_modules from prod-deps stage
COPY --from=prod-deps --chown=node:node /app/node_modules ./node_modules

# Copy compiled build output and package.json from builder stage
COPY --from=builder --chown=node:node /app/build ./build
COPY --from=builder --chown=node:node /app/package.json ./package.json

# Declare data volume mount point for SQLite database and uploaded coin images
VOLUME /app/data

# Run with non-root security privileges
USER node

EXPOSE 3000

# Container healthcheck using Node.js built-in fetch
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
    CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "build"]
