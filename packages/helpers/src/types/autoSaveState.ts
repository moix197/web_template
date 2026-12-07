/** Standard API response shape for auto-save operations */
export interface AutoSaveResponse {
    err: boolean;
    message?: string;
    data?: unknown;
}

/**
 * What a save callback resolves with: the API response, or nothing (a
 * callback that returns no response counts as a successful save).
 */
export type AutoSaveResult = AutoSaveResponse | undefined | void;

/**
 * Discriminated union for auto-save pipeline state.
 * Each status variant carries its associated data.
 */
export type AutoSaveState =
    | { status: "initializing" } // Waiting for initial data to load
    | { status: "idle" } // Data loaded, no pending changes
    | { status: "modified" } // User changed value, not saved yet
    | { status: "saving" } // Save operation in progress
    | { status: "saved"; response: AutoSaveResult } // Save succeeded, includes API response (if any)
    | { status: "error"; message: string }; // Save failed, includes error message
