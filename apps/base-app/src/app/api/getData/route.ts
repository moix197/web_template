import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { basicModels } from "@/data/models/models";
import { getDataFromDb } from "@moix197/db";
import { getTenantsForUser } from "@moix197/db/server/crud";
import { requireUserWithRole } from "@moix197/web_auth";
import { getConfigByCategory } from "@/data/config/configs";
import { allowedFieldsForAction } from "@moix197/web_auth/src/server/guard";

async function getDataRoute(req: Request): Promise<any> {
	const { searchParams } = new URL(req.url);
	const paramsObject = Object.fromEntries(searchParams.entries());
	const { category, data, activeTenantId } = paramsObject;
	let dataFromDb;

	//const allowedTenantRoles =
	//	category == "tenants" || category == "users" ? [] : ["owner", "user"];

	const { userToken, userTenant } = await requireUserWithRole({
		req,
		action: "read",
		requiredPermissions: category == "tenants" ? [] : [`${category}:read`],
		category: category,
		data: { tenantId: activeTenantId },
		populate: {
			path: "tenantId",
		},
	});

	const activeTenantConfigs = getConfigByCategory(
		userTenant?.tenantId?.industry
	);
	const cfgForCat = activeTenantConfigs[category];
	const readAllowed = allowedFieldsForAction(
		cfgForCat,
		"read",
		{
			tenantRole: userTenant?.role,
			systemRole: userToken?.role,
		},
		{
			categoryName: category,
			industry: userTenant?.tenantId?.industry,
			tenantRoleKey: userTenant?.role,
		}
	);

	const select = [...readAllowed, "_id"].join(" ");

	if (category == "tenants") {
		dataFromDb = await getTenantsForUser(userToken.id);
	} else {
		dataFromDb = await getDataFromDb({
			category,
			data: data,
			models: basicModels,
			activeTenantId: activeTenantId,
			select,
		});
	}

	return {
		result: {
			message: `${paramsObject.category} data retrieved successfully`,
			value: dataFromDb,
		},
	};
}

export const GET = apiHandler({ GET: getDataRoute });
