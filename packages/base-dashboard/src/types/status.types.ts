// Per-category fetch lifecycle status used by the dashboard data context.
//
// CANDIDATE FOR @moix197/helpers if reused outside dashboard.
// This is NOT a business status — it describes the state of an in-flight
// data request, not a domain entity. It intentionally lives here and not
// in `packages/helpers/src/types/statusTypes.ts`.
//
// Valid transitions (enforced by `getNextState` in Phase 4):
//   idle         -> loading      (FETCH_START)
//   loading      -> success      (FETCH_SUCCESS, matching reqId)
//   loading      -> error        (FETCH_ERROR, matching reqId)
//   loading      -> invalidated  (INVALIDATE)
//   success      -> loading      (FETCH_START — refetch)
//   success      -> invalidated  (INVALIDATE)
//   error        -> loading      (FETCH_START — retry)
//   invalidated  -> loading      (FETCH_START — post-invalidate refetch)
//   any          -> idle         (SCOPE_RESET)
// All other transitions are silent no-ops.
export type CategoryStatus =
    | { phase: "idle" }
    | { phase: "loading"; startedAt: number; reqId: string }
    | { phase: "success"; updatedAt: number }
    | { phase: "error"; error: string; failedAt: number }
    | { phase: "invalidated" };

export type StatusAction =
    | { type: "FETCH_START"; reqId: string }
    | { type: "FETCH_SUCCESS"; reqId: string }
    | { type: "FETCH_ERROR"; reqId: string; error: string }
    | { type: "INVALIDATE" }
    | { type: "SCOPE_RESET" };
