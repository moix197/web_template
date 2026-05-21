"use client";

import { useState, useEffect, useCallback } from "react";

/**
 * A local draft-buffer hook with explicit commit semantics.
 *
 * Holds a local copy of `externalValue` in state. The caller may update the
 * draft freely via `setDraft` without touching the external store.  When ready,
 * `commit()` fires `onCommit(draft)` once — the parent decides what to do
 * (e.g. update the URL).
 *
 * **External-reset behavior:** if `externalValue` changes (e.g. a preset is
 * loaded, `clearFilters` empties the URL, or a deep-link hydrates the page),
 * the draft is automatically re-synced to the new external value.  Any
 * uncommitted local changes are discarded — the external value wins.
 *
 * **Strict-Mode safety:** no timers, no refs.  The `useEffect` is idempotent:
 * double-invoking it just re-sets the draft to the same `externalValue`.
 *
 * @example
 * ```tsx
 * const { draft, setDraft, commit } = useDeferredCommit(filters, onApply);
 * // user types → setDraft({ ...draft, name: value })
 * // user clicks Search → commit() → onApply(draft) fires once
 * ```
 */
export function useDeferredCommit<T>(
    externalValue: T,
    onCommit: (value: T) => void,
): { draft: T; setDraft: (value: T) => void; commit: () => void } {
    const [draft, setDraft] = useState<T>(externalValue);

    // Sync external changes into the draft.  Idempotent: if externalValue
    // hasn't changed, this re-sets draft to the same value — a no-op for React.
    useEffect(() => {
        setDraft(externalValue);
    }, [externalValue]);

    const commit = useCallback(() => {
        onCommit(draft);
    }, [draft, onCommit]);

    return { draft, setDraft, commit };
}
