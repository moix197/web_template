"use client";
import { useState, useCallback, useRef, useEffect } from "react";
import { setNestedValue } from "@moix197/helpers";
import type {
    AutoSaveState,
    AutoSaveResponse,
    AutoSaveResult,
    DataRecord,
} from "@moix197/helpers";

const LONGEST_WAIT_MS = 10_000;
let latestSave: Promise<unknown> = Promise.resolve();

/**
 * Every field saves by itself. One after the other, so that two quick changes of
 * one person (also of a sum both fields belong to) do not count as two people
 * changing the record at the same moment. A save that hangs does not hold up the rest.
 */
function saveInOrder<T>(save: () => Promise<T>): Promise<T> {
    const tooLong = new Promise((resolve) => setTimeout(resolve, LONGEST_WAIT_MS));
    const current = Promise.race([latestSave, tooLong]).then(save);
    latestSave = current.catch(() => undefined);
    return current;
}

/**
 * Options for the useAutoSave hook
 */
export interface UseAutoSaveOptions<TValue = unknown> {
    /** Field name (supports nested paths like "event.location.name") */
    name: string;

    /** Current field value */
    value: TValue;

    /** Operation type - only "update" triggers auto-save */
    operationType?: string;

    hasReceivedData?: boolean;

    /** Callback function to save data */
    cb?: (data: DataRecord) => Promise<AutoSaveResult>;

    /** Array of calculated field names that depend on this field */
    calculatedFieldDependencies?: string[];

    /** Function to get calculated field values */
    getCalculatedFieldValue?: (fieldName: string) => unknown;

    /**
     * Optional function to extract/transform value before saving
     * Useful for complex inputs like InputSelect that need to extract
     * multiple values from a selected option
     */
    extractValueFn?: (value: TValue) => unknown;

    /**
     * Optional function to build the entire data object for saving
     * If provided, this completely replaces the default data building logic
     * Useful for complex inputs like InputSelect that need custom multi-field extraction
     * @param value - The current value
     * @param calculatedFields - Object containing calculated field values
     * @returns The complete data object to send to the save callback
     */
    customDataBuilder?: (
        value: TValue,
        calculatedFields: Record<string, unknown>,
    ) => DataRecord;

    /** Optional callback on successful save */
    onSuccess?: (response: AutoSaveResult) => void;

    /** Optional callback on save error */
    onError?: (response: AutoSaveResponse) => void;
}

/**
 * Return value from useAutoSave hook
 */
export interface UseAutoSaveReturn<TValue = unknown> {
    /** Current state of the auto-save pipeline (discriminated union) */
    saveState: AutoSaveState;

    /** Whether current value differs from last saved value */
    hasChanges: boolean;

    /** Trigger save manually (optionally with custom value) */
    triggerSave: (customValue?: TValue) => Promise<void>;

    /** Reset to initial state */
    reset: () => void;

    /** Last successfully saved value */
    latestValue: TValue;

    /**
     * Mark the field as modified by the user.
     * Call this on user interaction events (onChange, onPaste, etc.)
     * This is the ONLY way to trigger "modified" status - value changes alone don't trigger it.
     */
    markModified: () => void;
}

/**
 * Hook for auto-save behavior in form inputs
 *
 * Uses a state machine pattern with discriminated union for clean status tracking:
 * - initializing: Waiting for initial data to load (prevents false "modified" state)
 * - idle: Data loaded, no pending changes
 * - modified: User changed value (via markModified()), not saved yet
 * - saving: Save operation in progress
 * - saved: Save succeeded (includes response, auto-transitions to idle after 2s)
 * - error: Save failed (includes message, auto-transitions to modified/idle after 3s)
 *
 * IMPORTANT: "modified" status is ONLY set via markModified(), not by value changes.
 * This follows industry standard patterns (React Hook Form, Formik) where only user
 * interaction triggers dirty/modified state, not external value updates (websocket, etc.)
 */
export function useAutoSave<TValue = unknown>(
    options: UseAutoSaveOptions<TValue>,
): UseAutoSaveReturn<TValue> {
    const {
        name,
        value,
        operationType,
        hasReceivedData,
        cb,
        calculatedFieldDependencies,
        getCalculatedFieldValue,
        extractValueFn,
        customDataBuilder,
        onSuccess,
        onError,
    } = options;

    // Track last successfully saved value
    const [latestValue, setLatestValue] = useState(value);
    const latestValueRef = useRef(value); // Ref for immediate access in triggerSave (avoids stale closure)

    // Single source of truth - discriminated union state
    // Start in "initializing" to prevent false "modified" during async data load
    const [saveState, setSaveState] = useState<AutoSaveState>({
        status: "initializing",
    });

    // Timeout refs for auto-clearing feedback
    const successTimeoutRef = useRef<NodeJS.Timeout | null>(null);
    const errorTimeoutRef = useRef<NodeJS.Timeout | null>(null);

    // Ref to track if the component has mounted
    const isMountedRef = useRef(false);

    // --- VALUE SYNC LOGIC (External updates like websocket) ---
    // This effect syncs latestValue when value prop changes
    // It does NOT set "modified" - that only happens via markModified()
    useEffect(() => {
        if (operationType !== "update") return;

        // Track mount state
        if (!isMountedRef.current) {
            isMountedRef.current = true;
        }

        // Handle "initializing" state: sync latestValue and transition to idle
        if (saveState.status === "initializing") {
            // Sync latestValue if value has changed (initial data arriving)
            if (value !== latestValueRef.current) {
                setLatestValue(value);
                latestValueRef.current = value;
            }
            // Transition to "idle" after mount and data received
            if (isMountedRef.current && hasReceivedData) {
                setSaveState({ status: "idle" });
            }
            return;
        }

        // Handle "idle" state: external updates sync silently
        // Note: We do NOT set "modified" here - only markModified() does that
        if (saveState.status === "idle" && value !== latestValueRef.current) {
            // External update (websocket, parent state change) - sync silently
            setLatestValue(value);
            latestValueRef.current = value;
            // Stay in idle state - this is NOT a user modification
        }

        // Handle "modified" state: check if user reverted changes
        // If value returns to match latestValue, clear the modified status
        if (saveState.status === "modified" && value === latestValueRef.current) {
            // User reverted to original value - clear modified status
            setSaveState({ status: "idle" });
        }

        // Note: If "modified" and value !== latestValue, user still has unsaved changes
        // We do NOT sync latestValue here to preserve user's work

    }, [value, operationType, saveState.status, hasReceivedData]);

    // --- END OF VALUE SYNC LOGIC ---

    // Cleanup timeouts on unmount
    useEffect(() => {
        return () => {
            if (successTimeoutRef.current) {
                clearTimeout(successTimeoutRef.current);
            }
            if (errorTimeoutRef.current) {
                clearTimeout(errorTimeoutRef.current);
            }
        };
    }, []);

    /**
     * Mark the field as modified by the user.
     * This should be called by input components on user interaction events
     * (onChange, onPaste, onSelect, etc.)
     *
     * This is the ONLY way to transition to "modified" state.
     * Value changes alone do NOT trigger "modified" (industry standard pattern).
     */
    const markModified = useCallback(() => {
        // Only mark as modified if we're in idle state
        // If already modified, saving, or in error state, ignore
        if (saveState.status === "idle") {
            setSaveState({ status: "modified" });
        }
    }, [saveState.status]);

    /**
     * Trigger save operation
     */
    const triggerSave = useCallback(
        async (customValue?: TValue) => {
            const valueToSave = customValue ?? value;

            // Don't save if no changes or not in update mode
            if (
                latestValueRef.current === valueToSave ||
                operationType !== "update"
            ) {
                return;
            }

            // Ensure we're past initializing state if someone calls triggerSave early
            if (saveState.status === "initializing") {
                latestValueRef.current = value;
                setLatestValue(value);
            }

            // Don't save if no callback provided
            if (!cb) {
                return;
            }

            // Clear any existing timeouts
            if (successTimeoutRef.current) {
                clearTimeout(successTimeoutRef.current);
            }
            if (errorTimeoutRef.current) {
                clearTimeout(errorTimeoutRef.current);
            }

            // Transition to saving state
            setSaveState({ status: "saving" });

            try {
                let dataToSave: DataRecord;

                // Use custom data builder if provided (for complex inputs like InputSelect)
                if (customDataBuilder) {
                    // Build calculated fields object
                    const calculatedFields: Record<string, unknown> = {};
                    if (
                        calculatedFieldDependencies &&
                        getCalculatedFieldValue
                    ) {
                        calculatedFieldDependencies.forEach((calcFieldName) => {
                            const calcValue =
                                getCalculatedFieldValue(calcFieldName);
                            if (calcValue !== undefined && calcValue !== null) {
                                calculatedFields[calcFieldName] = calcValue;
                            }
                        });
                    }

                    // Let custom builder handle everything
                    dataToSave = customDataBuilder(
                        valueToSave,
                        calculatedFields,
                    );
                } else {
                    // Default data building logic
                    const tempObj: DataRecord = {};

                    // Extract value (allow custom extraction for complex inputs)
                    const extractedValue = extractValueFn
                        ? extractValueFn(valueToSave)
                        : valueToSave;

                    // Set the main field value (supports nested paths)
                    setNestedValue(tempObj, name, extractedValue);

                    // Include calculated fields that depend on this field
                    if (
                        calculatedFieldDependencies &&
                        getCalculatedFieldValue
                    ) {
                        calculatedFieldDependencies.forEach((calcFieldName) => {
                            const calcValue =
                                getCalculatedFieldValue(calcFieldName);
                            if (calcValue !== undefined && calcValue !== null) {
                                setNestedValue(
                                    tempObj,
                                    calcFieldName,
                                    calcValue,
                                );
                            }
                        });
                    }

                    dataToSave = tempObj;
                }

                // Call save callback
                const response = await saveInOrder(() => cb(dataToSave));

                if (!response?.err) {
                    // Success - transition to saved state with response
                    setLatestValue(valueToSave);
                    latestValueRef.current = valueToSave; // Keep ref in sync
                    setSaveState({ status: "saved", response });

                    // Call success callback
                    onSuccess?.(response);

                    // Auto-transition to idle after 2 seconds
                    successTimeoutRef.current = setTimeout(() => {
                        setSaveState({ status: "idle" });
                    }, 2000);
                } else {
                    // Error from API - transition to error state with message
                    const errorMsg = response?.message || "Update failed";
                    setSaveState({ status: "error", message: errorMsg });

                    // Call error callback
                    onError?.(response);

                    // Auto-transition to modified (if changes) or idle after 3 seconds
                    errorTimeoutRef.current = setTimeout(() => {
                        const stillHasChanges =
                            latestValueRef.current !== value;
                        setSaveState(
                            stillHasChanges
                                ? { status: "modified" }
                                : { status: "idle" },
                        );
                    }, 3000);
                }
            } catch (err) {
                // Exception during save - transition to error state
                const errorMsg =
                    err instanceof Error
                        ? err.message
                        : "Unknown error occurred";
                setSaveState({ status: "error", message: errorMsg });

                // Call error callback
                onError?.({ err: true, message: errorMsg });

                // Auto-transition to modified (if changes) or idle after 3 seconds
                errorTimeoutRef.current = setTimeout(() => {
                    const stillHasChanges = latestValueRef.current !== value;
                    setSaveState(
                        stillHasChanges
                            ? { status: "modified" }
                            : { status: "idle" },
                    );
                }, 3000);
            }
        },
        [
            value,
            operationType,
            cb,
            name,
            calculatedFieldDependencies,
            getCalculatedFieldValue,
            extractValueFn,
            customDataBuilder,
            onSuccess,
            onError,
        ],
    );

    /**
     * Reset to initial state
     */
    const reset = useCallback(() => {
        setLatestValue(value);
        latestValueRef.current = value;
        setSaveState({ status: "idle" });

        // Clear timeouts
        if (successTimeoutRef.current) {
            clearTimeout(successTimeoutRef.current);
        }
        if (errorTimeoutRef.current) {
            clearTimeout(errorTimeoutRef.current);
        }
    }, [value]);

    // Check if current value differs from last saved
    // Show "modified" based on state OR direct value comparison
    const hasChanges = saveState.status === "modified" || latestValue !== value;

    return {
        saveState,
        hasChanges,
        triggerSave,
        reset,
        latestValue,
        markModified,
    };
}
