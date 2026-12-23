/**
 * Next.js Instrumentation Hook
 *
 * This file is automatically called ONCE when the Next.js server starts.
 * Perfect for one-time initialization like workers, background jobs, etc.
 *
 * Documentation: https://nextjs.org/docs/app/building-your-application/optimizing/instrumentation
 *
 * NOTE: This only runs in Node.js runtime (server-side), not in Edge runtime
 *
 * IMPORTANT: This only sets up workers/background jobs that should run once.
 * Config setup (auth, mailer, file explorer) is handled by customApiHandler
 * to ensure configs are available before API routes execute.
 */

/** Initialize the queue workers (idempotent per instance); the inline driver also waits for them. */
async function startWorkers(): Promise<void> {
    // Build-time constant: keeps bullmq out of the edge instrumentation bundle
    // (Turbopack fails on bullmq 6's `node:crypto` re-export there)
    if (process.env.NEXT_RUNTIME !== "nodejs") return;
    const { setupWorkers, ensureWorkersReady } = await import("./config/setupWorkers");
    const { isInlineQueueDriver } = await import("@moix197/queue/server");

    // Initialize BullMQ workers (subscriptions, emails, scheduled jobs)
    setupWorkers();

    // Inline driver registers processors without network I/O; wait for it
    // so the first request on a fresh instance can already enqueue jobs
    if (isInlineQueueDriver()) {
        await ensureWorkersReady().catch((error: unknown) =>
            console.error("[Setup] Inline workers not ready:", error)
        );
    }
}

export async function register() {
    // Only run on server-side (not in Edge runtime)
    if (process.env.NEXT_RUNTIME === "nodejs") {
        // Env validation FIRST: strict mode (production default) throws one full
        // value-free report; a no-op during `next build`
        const { runEnvCheck } = await import("./config/env/report");
        runEnvCheck();

        // Per-IP rate limits need VERCEL or RATE_LIMIT_TRUSTED_PROXY: logs an
        // ERROR on every boot without them, repeated hourly while it holds
        // (throws with RATE_LIMIT_REQUIRE_CLIENT_IP=true)
        if (process.env.NEXT_PHASE !== "phase-production-build") {
            const { checkClientIpConfiguration } = await import("@moix197/rate-limit/server");
            checkClientIpConfiguration();
            const { startClientIpConfigReminder } = await import("./lib/clientIpConfigReminder");
            startClientIpConfigReminder();
            // Derived payment encryption pair: one warning, feature-named when an
            // enabled feature uses it, else generic; rejected APP_SECRET: the
            // error only. Never logs values
            const { warnIfDerivedKeyUsedByEnabledFeatures } = await import("./config/env/rules/features");
            const { reportAppSecretStatus } = await import("@moix197/helpers/src/server/appSecrets");
            const warned = warnIfDerivedKeyUsedByEnabledFeatures(process.env);
            reportAppSecretStatus(process.env, console, { derivedKeyWarning: !warned });
        }

        // Setup mailer config BEFORE workers start (workers need to send emails)
        const { setupMailer } = await import("./config/setupMailer");
        setupMailer();

        // Setup email integrations config BEFORE workers start (ingest worker needs Gmail config)
        const { setupEmailIntegrations } = await import("./config/setupEmailIntegrations");
        setupEmailIntegrations();

        // Setup AI email config BEFORE workers start (AI pipeline worker needs API key)
        const { setupAiEmail } = await import("./config/setupAiEmail");
        setupAiEmail();

        // System bootstrap BEFORE the rate-limit store and workers (Docker: workers
        // start with the system id). No-op at build; a failure is logged by the
        // gate and retried on the next request.
        const { ensureSystemBootstrap, onSystemBootstrapSuccess } = await import("./lib/systemBootstrap");
        const bootstrapped = await ensureSystemBootstrap().then(
            () => true,
            () => {
                console.error("[Bootstrap] Startup bootstrap failed; requests retry it");
                return false;
            }
        );

        // Durable rate-limit store BEFORE workers start (AI pipeline consumes the LLM budget)
        const { setupDurableRateLimitStore } = await import("./config/setupRateLimit");
        setupDurableRateLimitStore();

        await startWorkers();

        // Without a system tenant id setupWorkers skipped: retry once the gate
        // succeeds on a later request (a no-op when it already initialized)
        if (!bootstrapped) onSystemBootstrapSuccess(startWorkers);

        // Register graceful shutdown handlers
        const { setupGracefulShutdown } = await import("./config/setupWorkers");
        setupGracefulShutdown();
    }
}
