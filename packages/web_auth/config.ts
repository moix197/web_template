export const config: any = {
	checkIfItemExistsOnDb: null,
};

interface setAuthConfigType {
	checkIfItemExistsOnDb: any;
	basicModels: any;
	basicConfigs: any;
	industryRoleRegistry: any;
	secret: string;
}

function setAuthConfig({
	checkIfItemExistsOnDb,
	basicModels,
	basicConfigs,
	industryRoleRegistry,
	secret,
}: setAuthConfigType) {
	if (checkIfItemExistsOnDb) {
		config.checkIfItemExistsOnDb = checkIfItemExistsOnDb;
	}
	if (basicModels) {
		config.basicModels = basicModels;
	}

	if (basicConfigs) {
		config.basicConfigs = basicConfigs;
	}

	if (industryRoleRegistry) {
		config.industryRoleRegistry = industryRoleRegistry;
	}

	if (secret) {
		config.secret = secret;
	}
}

function getAuthConfig() {
	return config as any;
}

export { setAuthConfig, getAuthConfig };
