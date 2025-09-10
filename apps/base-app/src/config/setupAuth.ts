import { basicConfigs } from "@/data/config/configs";
import { basicModels } from "@/data/models/models";
import { industryRoleRegistry } from "@/data/roles/registry";
import { checkIfItemExistsOnDb } from "@moix197/db/server/crud";
import { setAuthConfig } from "@moix197/web_auth";

function setupAuth() {
	setAuthConfig({
		checkIfItemExistsOnDb,
		basicModels,
		basicConfigs,
		industryRoleRegistry: industryRoleRegistry,
		secret: process.env.NEXTAUTH_SECRET!,
	});
}

export { setupAuth };
