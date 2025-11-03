import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { requireUserWithRole } from "@moix197/web_auth";
import { basicModels } from "@/data/models/models";
import FileSystemModel from "@/data/models/FileSystem.model";

interface FileListRequest {
	rootName: string;
	parentPath?: string;
	itemId?: string;
}

interface FileListResponse {
	err?: boolean;
	message?: string;
	data?: any[];
}

async function listFiles(req: Request): Promise<FileListResponse> {
	// Get authenticated user info
	const { userTenant } = await requireUserWithRole({
		req,
		allowedSystemRoles: ["owner", "user"],
		models: basicModels,
	});

	const body = (await req.json()) as FileListRequest;
	const { rootName, parentPath, itemId } = body;

	if (!rootName) {
		return {
			err: true,
			message: "rootName is required",
		};
	}

	// Build query
	let query: any = {
		tenantId: userTenant.tenantId,
		rootName: rootName,
		isDirectory: false, // Only return files, not folders
	};

	// If parentPath is provided, filter by path
	if (parentPath) {
		query.path = { $regex: `^${parentPath}/` };
	} else if (itemId) {
		// If itemId is provided, construct the path
		query.path = { $regex: `^${rootName}/${itemId}/` };
	}

	// Query files - URLs are already stored in database from upload time
	const files = await FileSystemModel.find(query).sort({ createdAt: -1 }).lean();

	return {
		err: false,
		data: files,
	};
}

export const POST = apiHandler({ POST: listFiles });
