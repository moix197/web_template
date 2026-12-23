//import FileSystemModel from "../../../src/data/models/FileSystem.model";
import path from "path";
import { getStorageClient, getFileExplorerConfig } from "../../config";
import fs from "fs";
import type { FileSystemEntry, FileSystemDoc, FolderRef } from "../types";
import { assertFileSystemModel, isFileSystemDoc, isFolderRef } from "./fileSystemDoc";
import { requireUploadsRoot } from "./uploadsRoot";
const config = getFileExplorerConfig();

async function getRelatedPaths(
	parentId: unknown,
	name: string,
	dbItem: FolderRef | null = null
) {
	let itemPath = `${name}`; //Root folder
	let parentFolderPath = "";

	if (parentId) {
		const parentDbItem: unknown = dbItem
			? dbItem
			: await config.fileSystemModel?.findById(parentId);
		if (!isFolderRef(parentDbItem) || !parentDbItem.isDirectory) {
			throw new Error(
				"We couldn't proceed with the request at the moment, please try again later"
			);
		}
		//This one is the route without the base path
		parentFolderPath = parentDbItem.path;
		itemPath = `${parentDbItem.path}/${name}`;
	}

	let fullItemPath: string, fullParentFolderPath: string;

	if (process.env.STORAGE_ENVIROMENT == "supabase") {
		fullItemPath = `${process.env.UPLOADS_ROOT_PATH}/${itemPath}`;
		fullParentFolderPath = `${process.env.UPLOADS_ROOT_PATH}/${parentFolderPath}`;
	} else {
		//this one adds the BASE route in
		fullItemPath = path.resolve(requireUploadsRoot(), itemPath);
		fullParentFolderPath = path.resolve(requireUploadsRoot(), parentFolderPath);
	}

	return { itemPath, fullItemPath, parentFolderPath, fullParentFolderPath };
}

/** A folder row as the upload / create-folder paths use it. */
export interface ParentFolder {
	_id: unknown;
	name: string;
	path: string;
	isDirectory: true;
}

const FOLDER_UNAVAILABLE =
	"We couldn't prepare the destination folder, please try again later";

function readField(doc: unknown, key: string): unknown {
	return doc !== null && typeof doc === "object" ? Reflect.get(doc, key) : undefined;
}

/** Narrows a stored folder document; a row without an id or path can't parent a file. */
function toParentFolder(doc: unknown, name: string): ParentFolder {
	const id = readField(doc, "_id");
	const folderPath = readField(doc, "path");
	if (id == null || typeof folderPath !== "string" || folderPath === "") {
		throw new Error(FOLDER_UNAVAILABLE);
	}
	return { _id: id, name, path: folderPath, isDirectory: true };
}

async function getParentObjFromDb(
	name: string,
	path: string,
	parentId: unknown = null,
	rootName: string | null = null,
	tenantId?: string
): Promise<ParentFolder> {
	const contentObj = {
		name: name,
		isDirectory: true,
		parentId: parentId,
		path: path,
		rootName: rootName,
		tenantId: tenantId,
	};

	let result: unknown;
	try {
		result = await config.findOrCreateDocument(
			assertFileSystemModel(config.fileSystemModel),
			contentObj,
			contentObj
		);
	} catch (error) {
		console.error(`[file_explorer] Folder lookup/create failed for "${name}":`, error);
		throw new Error(FOLDER_UNAVAILABLE);
	}
	return toParentFolder(result, name);
}

async function getOrCreateParentFolder(
	parentCategory: string,
	parentFolderId: string,
	tenantId?: string
) {
	const rootPath = tenantId ? `${tenantId}/${parentCategory}` : parentCategory;

	let rootParent = await getParentObjFromDb(
		parentCategory,
		rootPath,
		null,
		null,
		tenantId
	);

	if (parentFolderId) {
		const parentUsingId = await getParentObjFromDb(
			parentFolderId,
			`${rootParent.path}/${parentFolderId}`,
			rootParent._id,
			parentCategory,
			tenantId
		);

		rootParent = parentUsingId;
	}

	return rootParent;
}

// Children are matched within the renamed item's own tenant (the item was
// loaded tenant-scoped), so a rename never rewrites another tenant's paths.
const updateChildrenPathRecursive = async (item: FileSystemDoc) => {
	if (item?.tenantId == null) {
		throw new Error("A tenant is required to update child paths");
	}
	const children = await config.fileSystemModel?.find({
		parentId: item._id,
		tenantId: item.tenantId,
	});

	const childDocs = Array.isArray(children)
		? children.filter(isFileSystemDoc)
		: [];

	for (const child of childDocs) {
		child.path = `${item.path}/${child.name}`;
		await child.save({ timestamps: false });

		if (child.isDirectory) await updateChildrenPathRecursive(child);
	}
};

export async function renameLocal(item: FileSystemEntry, newName: string) {
	const { itemPath: newItemPath, fullItemPath: newItemFullPath } =
		await getRelatedPaths(item.parentId, newName);
	const { fullItemPath: oldFullPath } = await getRelatedPaths(
		item.parentId,
		item.name
	);

	if (fs.existsSync(newItemFullPath)) {
		throw new Error("A file or folder with that name already exists!");
	}

	await fs.promises.rename(oldFullPath, newItemFullPath);

	return newItemPath;
}

export async function renameSupabase(
	item: FileSystemEntry,
	newName: string
): Promise<string> {
	const supabase = getStorageClient();
	// An unset bucket was interpolated as "undefined" before; String() keeps that.
	const bucketName = String(config.bucketName);
	const { itemPath: newItemPath } = await getRelatedPaths(
		item.parentId,
		newName
	);
	const { itemPath: oldItemPath } = await getRelatedPaths(
		item.parentId,
		item.name
	);

	// Check if new path already exists
	const { data: exists, error: headError } = await supabase.storage
		.from(bucketName)
		.list(newItemPath, { limit: 1 });

	if (exists && exists.length > 0) {
		throw new Error("A file or folder with that name already exists!");
	}

	// Move (rename)
	const { error: moveError } = await supabase.storage
		.from(bucketName)
		.move(oldItemPath, newItemPath);

	if (moveError) {
		throw new Error("We couldn't rename the file in Supabase storage.");
	}

	return newItemPath;
}

export {
	getRelatedPaths,
	getParentObjFromDb,
	getOrCreateParentFolder,
	updateChildrenPathRecursive,
};
