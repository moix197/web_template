import {
	findOrCreateDocument as defaultFindOrCreateDocument,
	insertDocument as defaultInsertDocument,
} from "@moix197/db/server";
import { createClient, SupabaseClient } from "@supabase/supabase-js";
import type { FileSystemModel } from "./src/types";

let supabase: SupabaseClient | null = null;
let serviceClient: SupabaseClient | null = null;

export interface FileExplorerState {
	findOrCreateDocument: typeof defaultFindOrCreateDocument;
	fileSystemModel: FileSystemModel | null;
	insertDocument: typeof defaultInsertDocument;
	enviroment?: string;
	bucketName?: string;
}

export const config: FileExplorerState = {
	findOrCreateDocument: defaultFindOrCreateDocument,
	fileSystemModel: null,
	insertDocument: defaultInsertDocument,
};

interface FileExplorerConfig {
	customFindOrCreate?: typeof defaultFindOrCreateDocument;
	customFileSystemModel?: FileSystemModel;
	customInsertDocument?: typeof defaultInsertDocument;
	enviroment?: string;
	bucketName?: string;
}

export function setFileExplorerConfig({
	customFindOrCreate,
	customFileSystemModel,
	customInsertDocument,
	enviroment,
	bucketName,
}: FileExplorerConfig) {
	if (customFindOrCreate) {
		config.findOrCreateDocument = customFindOrCreate;
	}
	if (customFileSystemModel) {
		config.fileSystemModel = customFileSystemModel;
	}
	if (customInsertDocument) {
		config.insertDocument = customInsertDocument;
	}
	if (enviroment) {
		config.enviroment = enviroment;
	}
	if (bucketName) {
		config.bucketName = bucketName;
	}
}

export function initSupabaseClient({
	url,
	anonKey,
}: {
	url: string;
	anonKey: string;
}) {
	supabase = createClient(url, anonKey);
}

export function getFileExplorerConfig(): FileExplorerState {
	return config;
}

export function getSupabaseClient(): SupabaseClient {
	if (!supabase) {
		throw new Error("Supabase client has not been initialized.");
	}
	return supabase;
}

export function initSupabaseServiceClient({
	url,
	serviceKey,
}: {
	url: string;
	serviceKey: string;
}) {
	serviceClient = createClient(url, serviceKey);
}

/**
 * Server-side storage client. Always the service-role client: the anon key
 * only works if the bucket allows anonymous writes, so there is no fallback.
 */
export function getStorageClient(): SupabaseClient {
	if (!serviceClient) {
		throw new Error(
			"Supabase storage service client has not been initialized. Set SUPABASE_SERVICE_ROLE_KEY."
		);
	}
	return serviceClient;
}

export function isPrivateBucketMode(): boolean {
	return serviceClient !== null;
}
