import { getOrCreateParentFolder, getRelatedPaths } from "../utils/helpers";
import { getFileExplorerConfig } from "../../config";
import fs from "fs";
import { isObjectIdString } from "@moix197/helpers/src/objectId";
import { isSafeItemName } from "./rename";

interface CreateFolderProps {
	name: string;
	parentId?: string;
	parentCategory?: string;
	parentFolderId?: string;
	tenantId: string;
}

// parentId comes from the client: it must be a folder of the caller's tenant.
async function findTenantParentFolder(fileSystemModel: any, parentId: unknown, tenantId: string) {
	if (!isObjectIdString(parentId)) throw new Error("Invalid parent folder");
	const parent = await fileSystemModel?.findOne({ _id: parentId, tenantId, isDirectory: true });
	if (!parent) throw new Error("Parent folder not found");
	return parent;
}

async function createFolder({
	name,
	parentId,
	parentCategory = "",
	parentFolderId = "",
	tenantId,
}: CreateFolderProps) {
	if (!isObjectIdString(tenantId)) {
		throw new Error("A tenant is required to create a folder");
	}
	if (!isSafeItemName(name)) {
		throw new Error("Invalid folder name");
	}
	const { fileSystemModel, insertDocument, enviroment } =
		getFileExplorerConfig();
	const parentFolder = parentId
		? await findTenantParentFolder(fileSystemModel, parentId, tenantId)
		: null;

	const rootParent = await getOrCreateParentFolder(
		parentCategory,
		parentFolderId,
		tenantId
	);

	if (!parentId && !rootParent) {
		throw new Error("We couldn't create the folder, please try again later");
	}

	let { itemPath, fullItemPath } = await getRelatedPaths(
		!parentId ? rootParent?._id : parentId,
		name,
		parentId ? parentFolder : rootParent
	);

	if (enviroment !== "supabase") {
		if (!fs.existsSync(fullItemPath)) {
			await fs.promises.mkdir(fullItemPath, { recursive: true });
		} else {
			throw new Error("Folder Already exists");
		}
	}

	const newDoc = insertDocument(fileSystemModel, {
		name,
		isDirectory: true,
		path: itemPath,
		parentId: parentId || (rootParent?._id && rootParent?._id),
		rootName: rootParent.name,
		tenantId,
	});

	if (!newDoc) {
		throw new Error("We couldn't create the folder, please try again later");
	}
}

export { createFolder };
