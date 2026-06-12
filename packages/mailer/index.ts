/**
 * Client-safe exports from @moix197/mailer
 *
 * This file contains only exports that are safe to import in both client and server code.
 * For server-only functionality (hooks, sendEmails, queueAdapter, workers),
 * import from @moix197/mailer/server instead.
 */

export * from "./src/mailer";
export * from "./src/config";
export * from "./src/emailTemplates";
export * from "./src/helpers/inviteEmailContent";

// NOTE: Server-only exports moved to server.ts:
// - hooks (uses sendEmails)
// - sendEmails (uses queueAdapter)
// - queueAdapter (uses BullMQ)
// - workers (use BullMQ)
//
// Use: import { handleEmailHook } from "@moix197/mailer/server";