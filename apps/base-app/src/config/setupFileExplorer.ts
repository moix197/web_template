import { basicModels } from "@/data/models/models";
import {
    initSupabaseClient,
    initSupabaseServiceClient,
    setFileExplorerConfig,
} from "@moix197/filex_explorer/config";

/**
 * Serverless filesystems are read-only/ephemeral, so local storage would lose
 * files (and path building in @moix197/filex_explorer follows
 * STORAGE_ENVIROMENT). Fail fast with a clear message instead.
 */
function assertStorageSupportedOnPlatform() {
    if (process.env.VERCEL && process.env.STORAGE_ENVIROMENT !== "supabase") {
        throw new Error(
            'Local file storage is not supported on Vercel. Set STORAGE_ENVIROMENT="supabase" and the Supabase env vars.'
        );
    }
}

/**
 * Supabase storage runs server-side with the service-role key only: the anon
 * key works only if the bucket allows anonymous writes, so a missing service
 * key fails at setup instead of silently degrading.
 */
function initSupabaseStorageClients() {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

    if (!url || !serviceKey) {
        throw new Error(
            'STORAGE_ENVIROMENT="supabase" requires NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY (server-side storage never uses the anon key).'
        );
    }

    initSupabaseServiceClient({ url, serviceKey });
    if (anonKey) initSupabaseClient({ url, anonKey });
}

/** "supabase" only when STORAGE_ENVIROMENT says so; anything else is local disk. */
function getStorageMode(): "supabase" | "local" {
    return process.env.STORAGE_ENVIROMENT === "supabase" ? "supabase" : "local";
}

function setupFileExplorer() {
    assertStorageSupportedOnPlatform();
    const storageMode = getStorageMode();

    // Must match the initialized clients: uploadFile / createFolder / rename /
    // readStoredFile branch on `enviroment`.
    setFileExplorerConfig({
        customFileSystemModel: basicModels["fileSystems"],
        enviroment: storageMode,
        bucketName: "files",
    });

    // Local storage (STORAGE_ENVIROMENT unset/"local") needs no Supabase keys.
    if (storageMode === "supabase") {
        initSupabaseStorageClients();
    }
}

export { setupFileExplorer };
