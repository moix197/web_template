/**
 * Shared sessionStorage key used by the MercadoPago two-redirect prorated-upgrade
 * flow (Option B). Stored by SelectionGrid (producer) and consumed by the
 * /payments/success and /payments/cancel pages.
 *
 * Keeping the constant here ensures a rename can never desync producer and consumers.
 */

/** Key under which the pending PreApproval URL (+ timestamp) is stored. */
export const MP_PENDING_APPROVAL_KEY = "mp_pending_approval_url";

/** TTL in milliseconds for a stored pending approval URL (15 minutes). */
export const MP_PENDING_APPROVAL_TTL_MS = 15 * 60 * 1000;

/** Shape of the value stored under MP_PENDING_APPROVAL_KEY. */
export interface MpPendingApprovalEntry {
    url: string;
    ts: number;
}
