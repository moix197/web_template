import { setupAuth } from "./setupAuth";
import { setupFileExplorer } from "./setupFileExplorer";
import { setupMailer } from "./setupMailer";
import { setupWorkers, setupGracefulShutdown } from "./setupWorkers";

function setupAllModules() {
	setupFileExplorer();
	setupAuth();
	setupMailer();
	setupWorkers(); // Initialize BullMQ workers (subscriptions + emails)
	setupGracefulShutdown(); // Register graceful shutdown handlers for workers
}

export { setupAllModules };
