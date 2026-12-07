import { isRecord } from "@moix197/helpers";
import type { FileSystemDoc, FileSystemModel, FolderRef } from "../types";

/** Narrows a query result to a saveable document; `null` / `undefined` and plain objects without `save` are rejected. */
export function isFileSystemDoc(value: unknown): value is FileSystemDoc {
	return isRecord(value) && typeof value.save === "function";
}

/** Narrows a query result to a folder with a string `path`. */
export function isFolderRef(value: unknown): value is FolderRef {
	return isRecord(value) && typeof value.path === "string";
}

export function assertFileSystemModel(
	model: FileSystemModel | null | undefined
): FileSystemModel {
	if (!model) {
		throw new Error("The file system model has not been configured");
	}
	return model;
}
