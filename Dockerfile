# syntax=docker/dockerfile:1

# ================================
# Stage 1: Dependencies
# ================================
FROM node:22-alpine AS deps

# Install libc6-compat for compatibility with some npm packages
RUN apk add --no-cache libc6-compat

WORKDIR /app

# Copy everything for dependency installation
# .dockerignore will exclude node_modules, .next, etc.
COPY . .

# Install dependencies (clean install for production)
# npm ci needs the full workspace structure to properly resolve dependencies
RUN npm ci

# ================================
# Stage 2: Builder
# ================================
FROM node:22-alpine AS builder

WORKDIR /app

# Copy everything from deps stage (source code + node_modules with workspace structure)
# This preserves workspace node_modules folders (e.g., /packages/mailer/node_modules/nodemailer)
COPY --from=deps /app ./

# Accept build-time arguments (passed from GitHub Actions)
ARG NEXT_PUBLIC_SUPABASE_URL
ARG NEXT_PUBLIC_SUPABASE_ANON_KEY
ARG NEXT_PUBLIC_REALTIME_WS_URL
ARG NEXT_PUBLIC_API_URL
ARG NEXT_PUBLIC_IMAGE_BASE_URL

# Set environment variables for build (Next.js needs NEXT_PUBLIC_* at build time)
ENV NEXT_TELEMETRY_DISABLED=1
ENV NODE_ENV=production
ENV NEXT_PUBLIC_SUPABASE_URL=$NEXT_PUBLIC_SUPABASE_URL
ENV NEXT_PUBLIC_SUPABASE_ANON_KEY=$NEXT_PUBLIC_SUPABASE_ANON_KEY
ENV NEXT_PUBLIC_REALTIME_WS_URL=$NEXT_PUBLIC_REALTIME_WS_URL
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL

# Build the application using Turbo
# This will build all packages and the base-app
# An empty image URL is unset, so Next.js does not inline "" over the runtime value
RUN if [ -z "$NEXT_PUBLIC_IMAGE_BASE_URL" ]; then unset NEXT_PUBLIC_IMAGE_BASE_URL; fi; npm run build

# ================================
# Stage 3: Runner (Production)
# ================================
FROM node:22-alpine AS runner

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

# Local uploads dir: a new named volume mounted here inherits this ownership
RUN mkdir -p /data/uploads && chown nextjs:nodejs /data/uploads

# Switch to non-root user
USER nextjs

# Expose port
EXPOSE 3000

# Set hostname to accept connections from anywhere
ENV PORT=3000
ENV HOSTNAME="0.0.0.0"

# Start the Next.js application
CMD ["node", "apps/base-app/server.js"]
