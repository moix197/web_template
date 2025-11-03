import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { createFolder } from "@moix197/file_explorer";
import { requireUserWithRole } from "@moix197/web_auth";
import { basicModels } from "@/data/models/models";

async function createFolderRoute(req: Request): Promise<any> {
	const body = await req.json();
	const { name, parentId, parentCategory, parentFolderId, tenantId } = body;

	// Authenticate user
	const { userTenant } = await requireUserWithRole({
		req,
		allowedSystemRoles: ["owner", "user"],
		category: "fileSystem",
		models: basicModels,
		data: tenantId ? { tenantId } : undefined,
		populate: { path: "tenantId" },
	});

	if (!userTenant) {
		return {
			err: true,
			message: "Authentication failed",
		};
	}

	await createFolder({
		name,
		parentId,
		parentCategory,
		parentFolderId,
		tenantId: userTenant.tenantId._id
			? userTenant.tenantId._id.toString()
			: userTenant.tenantId.toString(),
	});

	return {
		err: false,
		message: `Folder created successfully`,
	};
}

export const POST = apiHandler({ POST: createFolderRoute });
