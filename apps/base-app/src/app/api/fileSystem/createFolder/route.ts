import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { serverT } from "@moix197/i18n/server";
import { createFolder } from "@moix197/file_explorer";
import { getRequestContext } from "@moix197/next-server";
import { getMembershipTenantId } from "@moix197/server-helpers";

interface CreateFolderRequestBody {
	name: string;
	parentId?: string;
	parentCategory?: string;
	parentFolderId?: string;
	tenantId?: string;
}

async function createFolderRoute(): Promise<any> {
	const ctx = getRequestContext();
	const body = ctx.body as CreateFolderRequestBody;
	const { name, parentId, parentCategory, parentFolderId } = body;
	const { userTenant } = ctx;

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
