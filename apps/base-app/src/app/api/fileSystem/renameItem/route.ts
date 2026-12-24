import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { assertWorkspaceWritable } from "@/lib/workspaceWritable";
import { serverT } from "@moix197/i18n/server";
import { rename } from "@moix197/file_explorer";
import { getRequestContext } from "@moix197/next-server";
import { getMembershipTenantId } from "@moix197/server-helpers";
import { getDataFromDb } from "@moix197/db/server";
import { roleHasGlobalVisibilityForCategory } from "@moix197/helpers";
import type { DataRecord } from "@moix197/helpers";
import { checkUpdatePermission } from "@moix197/web_auth/src/server/membershipCheck";
import { basicModels } from "@/data/models/models";
import { getConfigByCategory } from "@/data/config/configs";
import { assertFileSystemRenameAccess } from "@/lib/fileSystemRenameAccess";
import { requireRouteUserTenant } from "@/lib/routeContext";

interface RenameItemRequestBody {
	id: string;
	newName: string;
	tenantId?: string;
}

async function renameItem(): Promise<{ message: string }> {
	const ctx = getRequestContext();
	// Unchecked here: assertFileSystemRenameAccess takes `id` as unknown and
	// rename() refuses an `id` or `newName` of the wrong type.
	const body = ctx.body as RenameItemRequestBody;
	const { id, newName } = body;
	const userTenant = requireRouteUserTenant(ctx);
	// A paused tenant is read-only (ended subscription or trial).
	assertWorkspaceWritable(userTenant);

	// Same owner rule as delete + update access on the item folder the entry lives in.
	await assertFileSystemRenameAccess(
		{ fileId: id, userTenant, userToken: ctx.userToken },
		{
			getConfigs: getConfigByCategory,
			getDataFromDb: getDataFromDb<DataRecord>,
			checkUpdatePermission,
			models: basicModels,
			hasGlobalVisibility: roleHasGlobalVisibilityForCategory,
		},
	);

	// rename() only touches an item of the verified membership's tenant
	await rename({ newName, id, tenantId: getMembershipTenantId(userTenant) });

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
