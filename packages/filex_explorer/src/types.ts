import type { IdLike } from "@moix197/helpers";
import type { DbModel, Filter, InsertModel } from "@moix197/db/server";

/** A stored file or folder row (the fields the file_explorer schema requires). */
export interface FileSystemEntry {
	_id?: unknown;
	name: string;
	path: string;
	isDirectory: boolean;
	parentId?: unknown;
	tenantId?: unknown;
}

/** A hydrated file-system document: an entry that can be saved back. */
export interface FileSystemDoc extends FileSystemEntry {
	save(options?: { timestamps?: boolean }): PromiseLike<unknown>;
}

/** The parent folder a new file or folder is placed under. */
export interface FolderRef {
	_id: unknown;
	path: string;
	isDirectory: boolean;
}

/**
 * The mongoose model behind the file system collection. Query results stay
 * `unknown` here and are narrowed by the guards in `utils/fileSystemDoc`.
 */
export type FileSystemModel = InsertModel &
	Pick<DbModel, "findOne"> & {
		findById(id: unknown): PromiseLike<unknown>;
		find(filter: Filter): PromiseLike<unknown>;
	};

/**
 * The document `uploadFile` returns. `url` is `null` at runtime when the
 * storage URL could not be generated; it is typed `string` because the
 * consumers (`FileMetadata` in server-helpers) require a string.
 */
export interface UploadedFileDoc {
	_id: IdLike;
	name: string;
	path: string;
	url: string;
	mimeType: string;
	size: number;
}

/** The slice of a web `File` the server upload path reads. */
export interface UploadableFile {
	name: string;
	type: string;
	size: number;
	arrayBuffer(): Promise<ArrayBuffer>;
}
