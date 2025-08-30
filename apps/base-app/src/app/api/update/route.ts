import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { basicModels } from "@/data/models/models";
import { updateItemFromDb } from "@moix197/db";
import { basicConfigs, getConfigByCategory } from "@/data/config/configs";
import { requireUserWithRole } from "@moix197/web_auth";
import { validateValuesFromDataModelAndReturnOnlyValidOnes } from "@moix197/validation";

async function updateDataRoute(req: Request): Promise<any> {
	const body = await req.json();

	const { userTenant } = await requireUserWithRole({
		req,
		allowedSystemRoles: ["owner", "user"],
		//TODO UPDATE ROLES FOR EACH TENANT TO COME FROM SOME KIND OF CONFIG
		//SO EACH TENANT CAN HAVE different access for each role
		allowedTenantRoles: ["owner"],
		models: basicModels,
		category: "userTenants",
		data: { tenantId: body?.activeTenant?._id },
		secret: process.env.NEXTAUTH_SECRET!,
		populate: {
			path: "tenantId",
		},
	});

	const activeTenantConfigs = getConfigByCategory(
		userTenant?.tenantId?.industry
	);

	const validatedValues = validateValuesFromDataModelAndReturnOnlyValidOnes({
		configs: activeTenantConfigs,
		category: body.category,
		values: body.data,
		validFields: activeTenantConfigs[body.category]?.forms["update"]?.values,
	});

	await updateItemFromDb({
		id: body.id,
		category: body.category,
		data: validatedValues,
		models: basicModels,
	});

	return {
		message: `${body.category} item UPDATED successfully`,
		//value: insertItem,
	};
}

export const POST = apiHandler({ POST: updateDataRoute });
