import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { serverT } from "@moix197/i18n/server";
import { rename } from "@moix197/file_explorer";
import { getRequestContext } from "@moix197/next-server";
import { getMembershipTenantId } from "@moix197/server-helpers";

interface RenameItemRequestBody {
	id: string;
	newName: string;
	tenantId?: string;
}

async function renameItem(): Promise<{ message: string }> {
	const ctx = getRequestContext();
	const body = ctx.body as RenameItemRequestBody;
	const { id, newName } = body;

	// rename() only touches an item of the verified membership's tenant
	await rename({ newName, id, tenantId: getMembershipTenantId(ctx.userTenant) });

	return {
		message: serverT("success.itemRenamed"),
	};
}

export const POST = apiHandler(
	{ POST: renameItem },
	{
		auth: {
			action: "update",
			systemRoles: ["owner", "user"],
			// Requiring a permission makes the guard resolve (and verify) the
			// caller's active membership in body.tenantId.
			requiredPermissions: ["fileSystem:update"],
			tenantIdFrom: "body.tenantId",
		},
	},
);
