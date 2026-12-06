import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { rename } from "@moix197/file_explorer";
import { requireUserWithRole } from "@moix197/web_auth";
import { basicModels } from "@/data/models/models";
import { getMembershipTenantId } from "@moix197/server-helpers";

async function renameItem(req: Request): Promise<any> {
	const body = await req.json();
	const { id, newName, tenantId } = body;

	// Authenticate user
	const { userTenant } = await requireUserWithRole({
		req,
		allowedSystemRoles: ["owner", "user"],
		requiredPermissions: ["fileSystem:update"],
		action: "update",
		category: "fileSystem",
		models: basicModels,
		data: { tenantId },
		populate: { path: "tenantId" },
	});

	if (!userTenant) {
		return {
			err: true,
			message: "Authentication failed",
		};
	}

	await rename({ newName, id, tenantId: getMembershipTenantId(userTenant) });

	return {
		err: false,
		message: `Renamed successfully`,
	};
}

export const POST = apiHandler({ POST: renameItem });
