/**
 * Auto-Save Status Hooks
 *
 * Re-exports hooks from AutoSaveStatusProvider for convenience.
 *
 * Performance Optimization - Use the right hook:
 * - useAutoSaveActions() - For triggering saves (95% of use cases, NEVER re-renders)
 * - useAutoSaveState() - For displaying statuses (only status display components)
 * - useAutoSaveStatus() - Legacy combo (causes re-renders, avoid in new code)
 */

export {
	useAutoSaveState,
	useAutoSaveActions,
	useAutoSaveStatus,
	AutoSaveStatusProvider,
	type AutoSaveStatus,
	type AutoSaveField,
} from "../providers/AutoSaveStatusProvider";
