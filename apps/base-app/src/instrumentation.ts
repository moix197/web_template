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

export async function register() {
    // Only run on server-side (not in Edge runtime)
    if (process.env.NEXT_RUNTIME === "nodejs") {
        // Setup mailer config BEFORE workers start (workers need to send emails)
        const { setupMailer } = await import("./config/setupMailer");
        setupMailer();

        // Setup email integrations config BEFORE workers start (ingest worker needs Gmail config)
        const { setupEmailIntegrations } = await import("./config/setupEmailIntegrations");
        setupEmailIntegrations();

        // Setup AI email config BEFORE workers start (AI pipeline worker needs API key)
        const { setupAiEmail } = await import("./config/setupAiEmail");
        setupAiEmail();

        const { setupWorkers, setupGracefulShutdown } = await import(
            "./config/setupWorkers"
        );

        // Initialize BullMQ workers (subscriptions, emails, scheduled jobs)
        setupWorkers();

        // Register graceful shutdown handlers
        setupGracefulShutdown();
    }
}
