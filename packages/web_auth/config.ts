import type {
	CategoryAccessConfig,
	ForwardedModels,
	IndustryRoleRegistry,
	ItemLookup,
} from "./src/types";

/** Per-category configs the guards read (access lists, forms, data scope). */
export type CategoryConfigRegistry = Record<string, CategoryAccessConfig | undefined>;

/** Wiring set once at startup by `setAuthConfig`; unset until then. */
export interface AuthConfigState {
	checkIfItemExistsOnDb: ItemLookup | null;
	basicModels?: ForwardedModels;
	basicConfigs?: CategoryConfigRegistry;
	industryRoleRegistry?: IndustryRoleRegistry;
	secret?: string;
}

export const config: AuthConfigState = {
	checkIfItemExistsOnDb: null,
};

/** Falsy entries are skipped (the current value is kept). */
interface setAuthConfigType {
	checkIfItemExistsOnDb?: ItemLookup | null;
	basicModels?: ForwardedModels | null;
	basicConfigs?: CategoryConfigRegistry | null;
	industryRoleRegistry?: IndustryRoleRegistry | null;
	secret?: string | null;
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

function getAuthConfig(): AuthConfigState {
	return config;
}

/**
 * The role registry from `setAuthConfig`. Reading it before setup throws a
 * TypeError, as the direct `config.industryRoleRegistry[industry]` read did.
 */
function getIndustryRoleRegistry(): IndustryRoleRegistry {
	const registry = config.industryRoleRegistry;
	if (!registry) {
		throw new TypeError(
			"Cannot read properties of undefined (auth industryRoleRegistry is not configured)",
		);
	}
	return registry;
}

export { setAuthConfig, getAuthConfig, getIndustryRoleRegistry };
