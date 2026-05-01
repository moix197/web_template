import { basicConfigs } from "@/data/config/configs";
import { basicModels } from "@/data/models/models";
import { updateItemFromDb, checkIfItemExistsOnDb } from "@moix197/db/server";
import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { UserFacingError } from "@moix197/next-server";
import { validateValuesFromDataModelAndReturnOnlyValidOnes } from "@moix197/validation";
import { requireUserWithRole } from "@moix197/web_auth";

async function switchTenantFunc(req: Request): Promise<any> {
	const body = await req.json();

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

	const itemExists = await checkIfItemExistsOnDb({
		category: "userTenants",
		data: { ...validatedValues, userId: user.userToken.id },
		models: basicModels,
	});

	if (itemExists?.status !== "active")
		throw new UserFacingError(
			"The user is not currently active in the selected workspace"
		);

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
