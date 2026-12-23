import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { assertWorkspaceWritable } from "@/lib/workspaceWritable";
import { serverT } from "@moix197/i18n/server";
import { createFolder } from "@moix197/file_explorer";
import { getRequestContext } from "@moix197/next-server";
import { getMembershipTenantId } from "@moix197/server-helpers";
import { getDataFromDb } from "@moix197/db/server";
import { checkUpdatePermission } from "@moix197/web_auth/src/server/membershipCheck";
import { basicModels } from "@/data/models/models";
import { getConfigByCategory } from "@/data/config/configs";
import {
	assertParentItemUpdateAccess,
	getParentCategoryConfig,
} from "@/lib/fileSystemParentAccess";
import { requireRouteUserTenant } from "@/lib/routeContext";
import type { AuthenticatedUserTenant, VerifiedSessionUser } from "@moix197/auth/src/types";
import type { DataRecord } from "@moix197/helpers";

interface CreateFolderRequestBody {
	name: string;
	parentId?: string;
	parentCategory?: string;
	parentFolderId?: string;
	tenantId?: string;
}

async function createFolderRoute(): Promise<{ message: string }> {
	const ctx = getRequestContext();
	// Unchecked here: createFolder() refuses a `name`, `parentId` or folder target
	// of the wrong type; authorizeFolderTarget takes them as unknown.
	const body = ctx.body as CreateFolderRequestBody;
	const { name, parentId, parentCategory, parentFolderId } = body;
	// requiredPermissions below: the guard resolved the membership or threw.
	const userTenant = requireRouteUserTenant(ctx);
	// A paused tenant is read-only (ended subscription or trial).
	assertWorkspaceWritable(userTenant);

	await authorizeFolderTarget(parentCategory, parentFolderId, userTenant, ctx.userToken);

	await createFolder({
		name,
		parentId,
		parentCategory,
		parentFolderId,
		// The verified membership's tenant, never the client-sent one
		tenantId: getMembershipTenantId(userTenant),
	});

	return {
		message: serverT("success.folderCreated"),
	};
}

// Client parentCategory/parentFolderId become the stored path: validate and
// authorize them before createFolder touches the DB or storage.
async function authorizeFolderTarget(
	parentCategory: unknown,
	parentFolderId: unknown,
	userTenant: AuthenticatedUserTenant,
	userToken: VerifiedSessionUser | undefined,
): Promise<void> {
	if (parentFolderId) {
		await assertParentItemUpdateAccess(
			{ category: parentCategory, itemId: parentFolderId, userTenant, userToken },
			{ getConfigs: getConfigByCategory, getDataFromDb: getDataFromDb<DataRecord>, checkUpdatePermission, models: basicModels },
		);
	} else if (parentCategory) {
		getParentCategoryConfig(parentCategory, getConfigByCategory(userTenant?.tenantId?.industry));
	}
}

export const POST = apiHandler(
	{ POST: createFolderRoute },
	{
		auth: {
			action: "create",
			systemRoles: ["owner", "user"],
			// Requiring a permission makes the guard resolve (and verify) the
			// caller's active membership in body.tenantId.
			requiredPermissions: ["fileSystem:create"],
			tenantIdFrom: "body.tenantId",
		},
	},
);
