import { setupAuth } from "./setupAuth";
import { setupFileExplorer } from "./setupFileExplorer";
import { setupMailer } from "./setupMailer";

function setupAllModules() {
	setupFileExplorer();
	setupAuth();
	setupMailer();
}

export { setupAllModules };
