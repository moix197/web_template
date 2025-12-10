"use client";
import { useState, useCallback, useRef, useEffect } from "react";
import { setNestedValue } from "@moix197/helpers";

/**
 * Options for the useAutoSave hook
 */
export interface UseAutoSaveOptions {
    /** Field name (supports nested paths like "event.location.name") */
    name: string;

    /** Current field value */
    value: any;

    /** Operation type - only "update" triggers auto-save */
    operationType?: string;

    /** Callback function to save data */
    cb?: (data: any) => Promise<{ err: boolean; message?: string }>;

    /** Array of calculated field names that depend on this field */
    calculatedFieldDependencies?: string[];

    /** Function to get calculated field values */
    getCalculatedFieldValue?: (fieldName: string) => any;

    /**
     * Optional function to extract/transform value before saving
     * Useful for complex inputs like InputSelect that need to extract
     * multiple values from a selected option
     */
    extractValueFn?: (value: any) => any;

    /**
     * Optional function to build the entire data object for saving
     * If provided, this completely replaces the default data building logic
     * Useful for complex inputs like InputSelect that need custom multi-field extraction
     * @param value - The current value
     * @param calculatedFields - Object containing calculated field values
     * @returns The complete data object to send to the save callback
     */
    customDataBuilder?: (
        value: any,
        calculatedFields: Record<string, any>
    ) => any;

    /** Optional callback on successful save */
    onSuccess?: (response: any) => void;

    /** Optional callback on save error */
    onError?: (response: any) => void;
}

/**
 * Return value from useAutoSave hook
 */
export interface UseAutoSaveReturn {
    /** Whether save is in progress */
    isLoading: boolean;

    /** Error message from last save attempt */
    error: string | null;

    /** Whether last save was successful */
    success: boolean;

    /** Whether current value differs from last saved value */
    hasChanges: boolean;

    /** Trigger save manually (optionally with custom value) */
    triggerSave: (customValue?: any) => Promise<void>;

    /** Reset to initial state */
    reset: () => void;

    /** Last successfully saved value */
    latestValue: any;
}

/**
 * Hook for auto-save behavior in form inputs
 * ...
 */
export function useAutoSave(options: UseAutoSaveOptions): UseAutoSaveReturn {
    const {
        name,
        value,
        operationType,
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

    // Loading state
    const [isLoading, setIsLoading] = useState(false);

    // Error message
    const [error, setError] = useState<string | null>(null);

    // Success state
    const [success, setSuccess] = useState(false);

    // Track if user has made changes (separate from value comparison)
    const [userHasInteracted, setUserHasInteracted] = useState(false);

    // Timeout refs for auto-clearing feedback
    const successTimeoutRef = useRef<NodeJS.Timeout | null>(null);
    const errorTimeoutRef = useRef<NodeJS.Timeout | null>(null);

    // --- REFINED INITIAL SYNC LOGIC ---

    // Flag to ensure we only sync initial data once (when it's loaded from outside)
    const isInitialValueSetRef = useRef(false);

    // Ref to track if the component has mounted (to skip first render)
    const isMountedRef = useRef(false);

    useEffect(() => {
        if (operationType !== "update") return;

        // On mount, set isMountedRef to true and set latestValue to the initial prop value.
        // This handles case 1: Initial load is available immediately.
        if (!isMountedRef.current) {
            isMountedRef.current = true;
            // The value is already set in useState(value), but we check if it's "empty"
            // to allow an external change to populate it later.
            if (value !== null && value !== undefined && value !== "") {
                isInitialValueSetRef.current = true;
            }
            return;
        }

        // Handle case 2: Data loads after mount (e.g., in a subsequent render)
        // If external data is loaded AND latestValue hasn't been synced AND the new value is different from the current saved value.
        if (!isInitialValueSetRef.current) {
            // Check if the new 'value' is different from what was set initially AND it's not empty (a real data load).
            // We use the initial value of latestValueRef (which is the value on mount) for comparison.
            if (
                value !== latestValueRef.current &&
                value !== null &&
                value !== undefined &&
                value !== ""
            ) {
                // This is the initial data load from the server/parent state.
                setLatestValue(value);
                latestValueRef.current = value; // Keep ref in sync
                isInitialValueSetRef.current = true;
                // Important: Do NOT set userHasInteracted here, as this is NOT user input.
                return;
            }
        }

        // Handle case 3: User interaction (always check against latestValue)
        // If we are past the initial sync AND the current value differs from the last saved value
        if (isInitialValueSetRef.current && value !== latestValueRef.current) {
            // This is a user change (typing/pasting) after the initial data has been loaded/synced.
            setUserHasInteracted(true);
        }
    }, [value, operationType]);

    // --- END OF REFINED INITIAL SYNC LOGIC ---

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
     * Trigger save operation
     */
    const triggerSave = useCallback(
        async (customValue?: any) => {
            const valueToSave = customValue ?? value;

            // Log for debugging (optional)
            console.log(
                "latestValueRef.current (saved)",
                latestValueRef.current
            );
            console.log("valueToSave (current)", valueToSave);

            // Don't save if no changes or not in update mode
            if (
                latestValueRef.current === valueToSave ||
                operationType !== "update"
            ) {
                return;
            }

            // Ensure initial value is considered 'set' now that we are saving
            isInitialValueSetRef.current = true;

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

            // Reset feedback states
            setError(null);
            setSuccess(false);
            setIsLoading(true);

            try {
                let dataToSave;

                // Use custom data builder if provided (for complex inputs like InputSelect)
                if (customDataBuilder) {
                    // Build calculated fields object
                    const calculatedFields: Record<string, any> = {};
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
                        calculatedFields
                    );
                } else {
                    // Default data building logic
                    const tempObj = {};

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
                                    calcValue
                                );
                            }
                        });
                    }

                    dataToSave = tempObj;
                }

                // Call save callback
                const response = await cb(dataToSave);

                if (!response?.err) {
                    // Success
                    setSuccess(true);
                    setLatestValue(valueToSave);
                    latestValueRef.current = valueToSave; // Keep ref in sync
                    setUserHasInteracted(false); // Reset interaction flag after successful save

                    // Call success callback
                    onSuccess?.(response);

                    // Auto-clear success after 2 seconds
                    successTimeoutRef.current = setTimeout(() => {
                        setSuccess(false);
                    }, 2000);
                } else {
                    // Error from API
                    const errorMsg = response?.message || "Update failed";
                    setError(errorMsg);

                    // Call error callback
                    onError?.(response);

                    // Auto-clear error after 3 seconds
                    errorTimeoutRef.current = setTimeout(() => {
                        setError(null);
                    }, 3000);
                }
            } catch (err) {
                // Exception during save
                const errorMsg =
                    err instanceof Error
                        ? err.message
                        : "Unknown error occurred";
                setError(errorMsg);

                // Call error callback
                onError?.({ err: true, message: errorMsg });

                // Auto-clear error after 3 seconds
                errorTimeoutRef.current = setTimeout(() => {
                    setError(null);
                }, 3000);
            } finally {
                setIsLoading(false);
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
        ]
    );

    /**
     * Reset to initial state
     */
    const reset = useCallback(() => {
        setLatestValue(value);
        latestValueRef.current = value;
        setUserHasInteracted(false);
        setError(null);
        setSuccess(false);
        setIsLoading(false);

        // Clear timeouts
        if (successTimeoutRef.current) {
            clearTimeout(successTimeoutRef.current);
        }
        if (errorTimeoutRef.current) {
            clearTimeout(errorTimeoutRef.current);
        }
    }, [value]);

    // Check if current value differs from last saved
    // Only show "modified" if user has actually interacted AND value changed
    const hasChanges = userHasInteracted && latestValue !== value;

    return {
        isLoading,
        error,
        success,
        hasChanges,
        triggerSave,
        reset,
        latestValue,
    };
}
