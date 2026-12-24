/**
 * Server-only exports from @moix197/mailer
 *
 * This file contains exports that have backend dependencies (BullMQ, queue system)
 * and should ONLY be imported in server-side code (API routes, server components, etc.)
 *
 * DO NOT import from this file in client-side code!
 *
 * Includes:
 * - hooks: Email hooks for lifecycle actions (uses sendEmails)
 * - sendEmails: Email sending functionality (uses queueAdapter)
 * - queueAdapter: Queue management for emails (uses BullMQ)
 * - workers: BullMQ workers for processing email jobs
 */

export { EMAIL_QUEUE, SCHEDULED_QUEUE } from "./src/constants";
export * from "./src/mailer";
export * from "./src/hooks";
export * from "./src/sendEmails";
export * from "./src/queueAdapter";
export * from "./src/workers/emailWorker";
export * from "./src/workers/scheduledJobWorker";
export * from "./src/helpers/notificationDigest";
export * from "./src/emailTemplates";
