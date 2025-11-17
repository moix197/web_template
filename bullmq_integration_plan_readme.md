Phase 1: Core Infrastructure (1-2 days) ⭐ START HERE

-   Create package structure: packages/queue/
-   Setup Redis connection manager with singleton pattern
-   Create QueueManager class for orchestration
-   Add TypeScript types and interfaces
-   Environment variables for Redis config
-   Deliverable: Working queue package that can add/process basic jobs

Phase 2: Subscription Lifecycle Workers (2-3 days) ⭐ CRITICAL

-   Implement 3 subscription workers:
    -   cancelExpiredSubscriptions - Cancel when cancelAt <= now()
    -   activateScheduledSubscriptions - Activate when scheduledActivationDate <= now()
    -   cancelPayPalSubscriptions - Cancel in PayPal 48hrs before period end
-   Add scheduled jobs (cron: every 15 minutes)
-   Add paypalCancelledAt field to Subscription model
-   Deliverable: Automated subscription lifecycle management

Phase 3: Email Queue Integration (2-3 days)

-   Create email worker for async processing
-   Add queue adapter to @moix197/mailer
-   Update email hook to use queue (with sync fallback)
-   Support all template types
-   Deliverable: Non-blocking email sending with retries

Phase 4: Config-Driven Queue Hooks (2-3 days)

-   Add new hook type: scheduleJob to lifecycle system
-   Enable delayed jobs from configs
-   String interpolation for job data
-   Examples:
    afterNew: [{
    type: "scheduleJob",
    queueName: "notifications",
    jobName: "send-reminder",
    delay: 86400000, // 24 hours
    data: { recipientId: "{createdBy}", message: "Reminder about {title}" }
    }]
-   Deliverable: Queue jobs configurable from category configs

Phase 5: Monitoring & Admin Dashboard (3-4 days)

-   Queue metrics API endpoint
-   Failed job retry functionality
-   Optional admin UI for queue management
-   Logging and alerting
-   Deliverable: Production visibility and control

Phase 6: Advanced Features (3-4 days)

-   Job patterns (recurring, chains, priorities)
-   Dead letter queue for permanent failures
-   Rate limiting and batch processing
-   Graceful shutdown and health checks
-   Deliverable: Production-ready scalability features

Total Timeline: 13-19 days (2.5-4 weeks)

Recommended Sequence

1.  Week 1: Phases 1-2 (core + subscriptions) - Critical path
2.  Week 2: Phases 3-4 (emails + config integration) - High value
3.  Week 3-4: Phases 5-6 (monitoring + polish) - Production ready

Key Integration Points

-   New package: @moix197/queue
-   Exports: initializeQueues, addJob, getQueueMetrics, addJobFromConfig
-   Config hook type: scheduleJob (alongside existing addValue, newItem, etc.)
-   Environment vars: REDIS*HOST, REDIS_PORT, QUEUE_CONCURRENCY*\*

Risk Mitigation

-   Redis HA with fallback to sync processing
-   Feature flags for gradual rollout
-   Idempotency to prevent duplicate processing
-   Connection pooling to prevent exhaustion
