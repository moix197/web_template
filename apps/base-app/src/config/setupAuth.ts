import { checkIfItemExistsOnDb } from "@moix197/db/server/crud";
import { setAuthConfig } from "@moix197/web_auth";

function setupAuth() {
	setAuthConfig({ checkIfItemExistsOnDb });
}

export { setupAuth };
