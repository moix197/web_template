import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { createFolder } from "@moix197/file_explorer";
import { getRequestContext } from "@moix197/next-server";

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
		tenantId: userTenant.tenantId._id
			? userTenant.tenantId._id.toString()
			: userTenant.tenantId.toString(),
	});

	return {
		err: false,
		message: `Folder created successfully`,
	};
}

export const POST = apiHandler(
	{ POST: createFolderRoute },
	{
		auth: {
			action: "create",
			systemRoles: ["owner", "user"],
			tenantIdFrom: "body.tenantId",
		},
	},
);
