export const config: any = {
	checkIfItemExistsOnDb: null,
};

interface setAuthConfigType {
	checkIfItemExistsOnDb: any;
}

function setAuthConfig({ checkIfItemExistsOnDb }: setAuthConfigType) {
	if (checkIfItemExistsOnDb) {
		config.checkIfItemExistsOnDb = checkIfItemExistsOnDb;
	}
}

function getAuthConfig() {
	return config as any;
}

export { setAuthConfig, getAuthConfig };
