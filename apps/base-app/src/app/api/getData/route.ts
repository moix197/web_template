import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { basicModels } from "@/data/models/models";
import { getDataFromDb } from "@moix197/db";
import { getTenantsForUser } from "@moix197/db/server/crud";
import { requireUserWithRole } from "@moix197/web_auth";

async function getDataRoute(req: Request): Promise<any> {
	const { searchParams } = new URL(req.url);
	const paramsObject = Object.fromEntries(searchParams.entries());
	const { category, data, activeTenantId } = paramsObject;
	let dataFromDb;

	const allowedTenantRoles =
		category == "tenants" || category == "users" ? [] : ["owner"];

	const { userToken } = await requireUserWithRole({
		req,
		allowedSystemRoles: ["owner", "user"],
		allowedTenantRoles,
		models: basicModels,
		category: "userTenants",
		data: { tenantId: activeTenantId },
		secret: process.env.NEXTAUTH_SECRET!,
	});

	if (category == "tenants") {
		dataFromDb = await getTenantsForUser(userToken.id);
	} else {
		dataFromDb = await getDataFromDb({
			category,
			data: data,
			models: basicModels,
			activeTenantId: activeTenantId,
		});
	}

	if (category == "invites") {
		console.log("dataFromDb", dataFromDb);
	}

	return {
		result: {
			message: `${paramsObject.category} data retrieved successfully`,
			value: dataFromDb,
		},
	};
}

export const GET = apiHandler({ GET: getDataRoute });
