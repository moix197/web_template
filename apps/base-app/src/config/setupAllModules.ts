import { setupAuth } from "./setupAuth";
import { setupFileExplorer } from "./setupFileExplorer";
import { setupMailer } from "./setupMailer";
import { setupWorkers, setupGracefulShutdown } from "./setupWorkers";

// Singleton flag to ensure setup only runs once per server instance
let modulesInitialized = false;

function setupAllModules() {
	// Skip if already initialized (prevents re-running on every API route import)
	if (modulesInitialized) {
		return;
	}

	console.log("[Setup] Initializing all modules...");

	setupFileExplorer();
	setupAuth();
	setupMailer();
	setupWorkers(); // Initialize BullMQ workers (subscriptions + emails)
	setupGracefulShutdown(); // Register graceful shutdown handlers for workers

	modulesInitialized = true;
	console.log("[Setup] All modules initialized");
}

export { setupAllModules };
