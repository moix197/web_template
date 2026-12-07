import {
	renameLocal,
	renameSupabase,
	updateChildrenPathRecursive,
} from "../utils/helpers";
import { getFileExplorerConfig } from "../../config";
import { isObjectIdString } from "@moix197/helpers/src/objectId";
import { isFileSystemDoc } from "../utils/fileSystemDoc";

interface RenameProps {
	newName: string;
	id: string;
	tenantId: string;
}

const MAX_NAME_LENGTH = 255;

// A new name is a single path segment: no separators, traversal or control chars.
function isSafeItemName(name: unknown): name is string {
	return (
		typeof name === "string" &&
		name.trim().length > 0 &&
		name.length <= MAX_NAME_LENGTH &&
		name !== "." &&
		name !== ".." &&
		!/[\\/\x00-\x1f]/.test(name)
	);
}

async function rename({ newName, id, tenantId }: RenameProps): Promise<void> {
	if (!isObjectIdString(id) || !isObjectIdString(tenantId)) {
		throw new Error("A valid item and tenant are required");
	}
	if (!isSafeItemName(newName)) {
		throw new Error("Invalid name");
	}

	const { fileSystemModel, enviroment } = getFileExplorerConfig();

	const item = await fileSystemModel?.findOne({ _id: id, tenantId });
	if (!isFileSystemDoc(item)) {
		throw new Error(
			"We couldn't proceed with the update, please try again later"
		);
	}

	let newItemPath: string;

	if (enviroment === "supabase") {
		newItemPath = await renameSupabase(item, newName);
	} else {
		newItemPath = await renameLocal(item, newName);
	}

	item.name = newName;
	item.path = newItemPath;

	await item.save();

	if (item.isDirectory) {
		await updateChildrenPathRecursive(item);
	}
}

/*async function rename({ newName, id }: RenameProps) {
	const { fileSystemModel, enviroment } = getFileExplorerConfig();

	const item = await fileSystemModel?.findById(id);

	if (!item) {
		throw new Error(
			"We couldn't proceed with the update, please try again later"
		);
	}

	let { itemPath, fullItemPath } = await getRelatedPaths(
		item.parentId,
		newName
	);
	const newItemPath = itemPath;
	const newItemFullPath = fullItemPath;

	const oldPaths = await getRelatedPaths(item.parentId, item.name);
	const oldFullPath = oldPaths.fullItemPath;

	if (fs.existsSync(newItemFullPath)) {
		throw new Error("A file or folder with that name already exists!");
	}

	await fs.promises.rename(oldFullPath, newItemFullPath);

	item.name = newName;
	item.path = newItemPath;

	const result = await item.save();

	if (item.isDirectory) {
		await updateChildrenPathRecursive(item);
	}
}*/

export { rename, isSafeItemName };
