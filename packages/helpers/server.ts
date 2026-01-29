/**
 * Server-only exports from @moix197/helpers
 *
 * DO NOT import from this file in client-side code!
 *
 * Re-exports from @moix197/server-helpers for backwards compatibility.
 *
 * Includes:
 * - addValuesFromConfig: Execute lifecycle hooks (beforeNew, afterUpdate, etc.)
 * - relationshipHelpers: Manage data relationships
 * - recipientHelpers: Resolve notification/email recipients
 * - notificationHelpers: Send notifications
 */

export * from "@moix197/server-helpers";
