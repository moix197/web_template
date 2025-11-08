"use client";

import React, {
	createContext,
	useContext,
	useState,
	useMemo,
	useCallback,
	useRef,
} from "react";

// Types
export type AutoSaveStatus = "saving" | "saved" | "error";

export interface AutoSaveField {
	id: string;
	fieldName: string;
	status: AutoSaveStatus;
	error?: string;
	timestamp: number;
}

interface AutoSaveActions {
	trackSave: (fieldName: string, status: AutoSaveStatus) => string;
	updateStatus: (id: string, status: AutoSaveStatus, error?: string) => void;
	clearStatus: (id: string) => void;
	clearAllStatuses: () => void;
}

// Split contexts for performance (prevents re-renders)
const AutoSaveStateContext = createContext<AutoSaveField[]>([]);
const AutoSaveActionsContext = createContext<AutoSaveActions | null>(null);

// Provider component
export function AutoSaveStatusProvider({
	children,
}: {
	children: React.ReactNode;
}) {
	const [statuses, setStatuses] = useState<AutoSaveField[]>([]);
	const timeoutRefs = useRef<Map<string, NodeJS.Timeout>>(new Map());

	// Generate unique ID for each save operation
	const generateId = useCallback(() => {
		return `save-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
	}, []);

	// Track a new save operation
	const trackSave = useCallback(
		(fieldName: string, status: AutoSaveStatus = "saving"): string => {
			const id = generateId();
			const newField: AutoSaveField = {
				id,
				fieldName,
				status,
				timestamp: Date.now(),
			};

			setStatuses((prev) => [...prev, newField]);
			return id;
		},
		[generateId]
	);

	// Update status of existing save operation
	const updateStatus = useCallback(
		(id: string, status: AutoSaveStatus, error?: string) => {
			setStatuses((prev) =>
				prev.map((field) =>
					field.id === id
						? { ...field, status, error, timestamp: Date.now() }
						: field
				)
			);

			// Auto-clear 'saved' status after 2 seconds
			if (status === "saved") {
				// Clear any existing timeout for this ID
				const existingTimeout = timeoutRefs.current.get(id);
				if (existingTimeout) {
					clearTimeout(existingTimeout);
				}

				// Set new timeout
				const timeout = setTimeout(() => {
					setStatuses((prev) => prev.filter((field) => field.id !== id));
					timeoutRefs.current.delete(id);
				}, 2000);

				timeoutRefs.current.set(id, timeout);
			}
		},
		[]
	);

	// Manually clear a status
	const clearStatus = useCallback((id: string) => {
		setStatuses((prev) => prev.filter((field) => field.id !== id));

		// Clear timeout if exists
		const timeout = timeoutRefs.current.get(id);
		if (timeout) {
			clearTimeout(timeout);
			timeoutRefs.current.delete(id);
		}
	}, []);

	// Clear all statuses
	const clearAllStatuses = useCallback(() => {
		setStatuses([]);

		// Clear all timeouts
		timeoutRefs.current.forEach((timeout) => clearTimeout(timeout));
		timeoutRefs.current.clear();
	}, []);

	// Memoize actions to prevent re-renders (stable reference)
	const actions = useMemo(
		() => ({
			trackSave,
			updateStatus,
			clearStatus,
			clearAllStatuses,
		}),
		[trackSave, updateStatus, clearStatus, clearAllStatuses]
	);

	return (
		<AutoSaveActionsContext.Provider value={actions}>
			<AutoSaveStateContext.Provider value={statuses}>
				{children}
			</AutoSaveStateContext.Provider>
		</AutoSaveActionsContext.Provider>
	);
}

// Hook for components that display statuses (re-renders on state change)
export function useAutoSaveState(): AutoSaveField[] {
	const context = useContext(AutoSaveStateContext);
	if (context === undefined) {
		throw new Error(
			"useAutoSaveState must be used within AutoSaveStatusProvider"
		);
	}
	return context;
}

// Hook for components that trigger saves (NEVER re-renders)
export function useAutoSaveActions(): AutoSaveActions {
	const context = useContext(AutoSaveActionsContext);
	if (!context) {
		throw new Error(
			"useAutoSaveActions must be used within AutoSaveStatusProvider"
		);
	}
	return context;
}

// Legacy hook (combines both - causes re-renders, avoid in new code)
export function useAutoSaveStatus(): {
	statuses: AutoSaveField[];
	actions: AutoSaveActions;
} {
	const statuses = useAutoSaveState();
	const actions = useAutoSaveActions();
	return { statuses, actions };
}
