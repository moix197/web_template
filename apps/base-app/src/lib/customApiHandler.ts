// lib/apiHandlerWithSetup.ts
import { apiHandler } from "@moix197/next-ui";
import { setupAuth } from "@/config/setupAuth";
import { setupFileExplorer } from "@/config/setupFileExplorer";
import { setupMailer } from "@/config/setupMailer";

type HandlerFunction = (req: Request) => Promise<any>;

interface Handlers {
	GET?: HandlerFunction;
	POST?: HandlerFunction;
	PUT?: HandlerFunction;
	DELETE?: HandlerFunction;
}

// Singleton flag for config setup (not workers - those are in instrumentation.ts)
let configInitialized = false;

/**
 * Custom API handler wrapper
 *
 * Sets up configs (auth, mailer, file explorer) that need to be available
 * before API routes run. Uses singleton pattern to prevent re-initialization.
 *
 * NOTE: Worker setup (BullMQ) is handled by src/instrumentation.ts which runs
 * once on server startup. We don't set up workers here to avoid duplication.
 */
function customApiHandler(handlers: Handlers) {
	// Setup configs if not already done (fast, can run multiple times safely)
	if (!configInitialized) {
		setupFileExplorer();
		setupAuth();
		setupMailer();
		configInitialized = true;
	}

	return apiHandler(handlers);
}

export { customApiHandler };
