# syntax=docker/dockerfile:1

# ================================
# Stage 1: Dependencies
# ================================
FROM node:20-alpine AS deps

# Install libc6-compat for compatibility with some npm packages
RUN apk add --no-cache libc6-compat

WORKDIR /app

# Copy package files for dependency installation
COPY package.json package-lock.json* ./
COPY turbo.json ./

# Copy package.json files (actual package names in your monorepo)
COPY apps/base-app/package.json ./apps/base-app/package.json
COPY packages/base-dashboard/package.json ./packages/base-dashboard/package.json
COPY packages/base-ui/package.json ./packages/base-ui/package.json
COPY packages/book/package.json ./packages/book/package.json
COPY packages/cubone_explorer/package.json ./packages/cubone_explorer/package.json
COPY packages/db/package.json ./packages/db/package.json
COPY packages/filex_explorer/package.json ./packages/filex_explorer/package.json
COPY packages/forms/package.json ./packages/forms/package.json
COPY packages/helpers/package.json ./packages/helpers/package.json
COPY packages/mailer/package.json ./packages/mailer/package.json
COPY packages/next-ui/package.json ./packages/next-ui/package.json
COPY packages/notifications/package.json ./packages/notifications/package.json
COPY packages/payments/package.json ./packages/payments/package.json
COPY packages/pdf_handler/package.json ./packages/pdf_handler/package.json
COPY packages/queue/package.json ./packages/queue/package.json
COPY packages/realtime-server/package.json ./packages/realtime-server/package.json
COPY packages/scroll-animation/package.json ./packages/scroll-animation/package.json
COPY packages/server-helpers/package.json ./packages/server-helpers/package.json
COPY packages/text_editor/package.json ./packages/text_editor/package.json
COPY packages/validation/package.json ./packages/validation/package.json
COPY packages/web_auth/package.json ./packages/web_auth/package.json
COPY packages/workspaces/package.json ./packages/workspaces/package.json

# Install dependencies (clean install for production)
RUN npm ci

# ================================
# Stage 2: Builder
# ================================
FROM node:20-alpine AS builder

WORKDIR /app

# Copy dependencies from deps stage
COPY --from=deps /app/node_modules ./node_modules
COPY --from=deps /app/package.json ./package.json

# Copy all source code
COPY . .

# Accept build-time arguments (passed from GitHub Actions)
ARG NEXT_PUBLIC_SUPABASE_URL
ARG NEXT_PUBLIC_SUPABASE_ANON_KEY
ARG NEXT_PUBLIC_REALTIME_WS_URL
ARG NEXT_PUBLIC_API_URL

# Set environment variables for build (Next.js needs NEXT_PUBLIC_* at build time)
ENV NEXT_TELEMETRY_DISABLED=1
ENV NODE_ENV=production
ENV NEXT_PUBLIC_SUPABASE_URL=$NEXT_PUBLIC_SUPABASE_URL
ENV NEXT_PUBLIC_SUPABASE_ANON_KEY=$NEXT_PUBLIC_SUPABASE_ANON_KEY
ENV NEXT_PUBLIC_REALTIME_WS_URL=$NEXT_PUBLIC_REALTIME_WS_URL
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL

# Build the application using Turbo
# This will build all packages and the base-app
RUN npm run build

# ================================
# Stage 3: Runner (Production)
# ================================
FROM node:20-alpine AS runner

WORKDIR /app

# Set production environment
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1

# Create non-root user for security
RUN addgroup --system --gid 1001 nodejs
RUN adduser --system --uid 1001 nextjs

# Copy standalone output from builder
# Next.js standalone includes all necessary dependencies
COPY --from=builder --chown=nextjs:nodejs /app/apps/base-app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/apps/base-app/.next/static ./apps/base-app/.next/static
COPY --from=builder --chown=nextjs:nodejs /app/apps/base-app/public ./apps/base-app/public

# Switch to non-root user
USER nextjs

# Expose port
EXPOSE 3000

# Set hostname to accept connections from anywhere
ENV PORT=3000
ENV HOSTNAME="0.0.0.0"

# Start the Next.js application
CMD ["node", "apps/base-app/server.js"]
