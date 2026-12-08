import { getOrCreateParentFolder, getRelatedPaths } from "../utils/helpers";
import { getFileExplorerConfig } from "../../config";
import fs from "fs";
import { isObjectIdString } from "@moix197/helpers/src/objectId";
import { isSafeItemName } from "./rename";
import { findTenantParentFolder } from "./tenantFolder";
import { assertFileSystemModel } from "../utils/fileSystemDoc";
import { assertValidFolderTarget } from "../utils/validation";

interface CreateFolderProps {
	name: string;
	parentId?: string;
	parentCategory?: string;
	parentFolderId?: string;
	tenantId: string;
}

// `<tenantId>/<category>/<itemId>`: folders at or above this depth sit where item
// folders live, so an ObjectId-shaped name there could pose as another item's
// folder (file-to-item checks such as isFileInItemFolder trust that segment).
const ITEM_FOLDER_DEPTH = 3;

function assertNotPosingAsItemFolder(name: string, itemPath: string): void {
	if (isObjectIdString(name) && itemPath.split("/").length <= ITEM_FOLDER_DEPTH) {
		throw new Error("Invalid folder name");
	}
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
	if (parentId && !isObjectIdString(parentId)) {
		throw new Error("Invalid parent folder");
	}
	assertValidFolderTarget(parentCategory, parentFolderId);
	const { fileSystemModel, insertDocument, enviroment } =
		getFileExplorerConfig();

	const rootParent = await getOrCreateParentFolder(
		parentCategory,
		parentFolderId,
		tenantId
	);
	// parentId comes from the client: it must be a folder of the caller's tenant
	// inside the item folder the route authorized.
	const parentFolder = parentId
		? await findTenantParentFolder(fileSystemModel, parentId, tenantId, rootParent?.path)
		: null;

	if (!parentId && !rootParent) {
		throw new Error("We couldn't create the folder, please try again later");
	}

	let { itemPath, fullItemPath } = await getRelatedPaths(
		!parentId ? rootParent?._id : parentId,
		name,
		parentId ? parentFolder : rootParent
	);

	assertNotPosingAsItemFolder(name, itemPath);

	if (enviroment !== "supabase") {
		if (!fs.existsSync(fullItemPath)) {
			await fs.promises.mkdir(fullItemPath, { recursive: true });
		} else {
			throw new Error("Folder Already exists");
		}
	}

	const newDoc = await insertDocument(assertFileSystemModel(fileSystemModel), {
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
