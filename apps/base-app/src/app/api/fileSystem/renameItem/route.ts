import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { serverT } from "@moix197/i18n/server";
import { rename } from "@moix197/file_explorer";
import { getRequestContext } from "@moix197/next-server";

interface RenameItemRequestBody {
	id: string;
	newName: string;
	tenantId?: string;
}

async function renameItem(): Promise<any> {
	const body = getRequestContext().body as RenameItemRequestBody;
	const { id, newName } = body;

	await rename({ newName, id });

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
			tenantIdFrom: "body.tenantId",
		},
	},
);
