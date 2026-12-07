// Auth not migrated to middleware — this route is currently a stub; a bare
// `return;` immediately after `await req.json()` short-circuits before the
// requireUserWithRole call runs, so no auth gate is currently enforced.
// Adding routeConfig.auth would silently change observable behavior
// (currently all callers — authed or not — receive `undefined`; with
// middleware, unauthed callers would 401). Phase 8 is auth migration, not
// stub-route cleanup. Revisit if/when this endpoint is brought back into
// active use.
// See plans/API_MIDDLEWARE_FRAMEWORK.md Phase 8.
import { basicConfigs } from "@/data/config/configs";
import { basicModels } from "@/data/models/models";
import { updateItemFromDb, checkIfItemExistsOnDb } from "@moix197/db/server";
import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { UserFacingError } from "@moix197/next-server";
import { validateValuesFromDataModelAndReturnOnlyValidOnes } from "@moix197/validation";
import { requireUserWithRole } from "@moix197/web_auth";
import type { UserTenantRecord } from "@moix197/auth/src/types";

interface TenantSwitchResponse {
	message: string;
	value: unknown;
}

async function switchTenantFunc(req: Request): Promise<TenantSwitchResponse | undefined> {
	const body: { _id?: unknown } = await req.json();

	return;
	const user = await requireUserWithRole({
		req,
		allowedSystemRoles: ["owner", "user"],
		//allowedTenantRoles: ["owner"],
		secret: process.env.NEXTAUTH_SECRET!,
		category: "userTenants",
		models: basicModels,
	});

	const validatedValues = validateValuesFromDataModelAndReturnOnlyValidOnes({
		configs: basicConfigs,
		category: "tenants",
		values: { tenantId: body._id },
		validFields: [{ name: "tenantId", validation: "text" }],
	});

	const itemExists = await checkIfItemExistsOnDb<Pick<UserTenantRecord, "status">>({
		category: "userTenants",
		data: { ...validatedValues, userId: user.userToken.id },
		models: basicModels,
	});

	if (itemExists?.status !== "active")
		throw new UserFacingError({ key: "errors.userNotActiveInWorkspace", statusCode: 403 });

	const updatedItem = await updateItemFromDb({
		id: user?.userToken?.id,
		category: "users",
		data: { lastSelectedTenantId: validatedValues.tenantId },
		models: basicModels,
	});

	return {
		message: `Active workspace updated`,
		value: updatedItem,
	};
}

export const POST = apiHandler({ POST: switchTenantFunc });
