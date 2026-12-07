import { basicModels } from "@/data/models/models";
import { setFileExplorerConfig } from "@moix197/file_explorer";
import {
    initSupabaseClient,
    initSupabaseServiceClient,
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

function setupFileExplorer() {
    assertStorageSupportedOnPlatform();

    const fileSystemModel = basicModels["fileSystems"];

    setFileExplorerConfig({
        customFileSystemModel: fileSystemModel,
        enviroment: "supabase",
        bucketName: "files",
    });

    // Runtime guard - validate environment variables
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

    if (!url || !anonKey) {
        console.error("❌ Supabase environment variables missing:", {
            NEXT_PUBLIC_SUPABASE_URL: !!url,
            NEXT_PUBLIC_SUPABASE_ANON_KEY: !!anonKey,
        });
        throw new Error(
            "Supabase configuration missing. Check NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY environment variables."
        );
    }

    initSupabaseClient({
        url: url,
        anonKey: anonKey,
    });

    // Initialize service client if service role key is available (for private buckets)
    if (process.env.SUPABASE_SERVICE_ROLE_KEY) {
        initSupabaseServiceClient({
            url: process.env.NEXT_PUBLIC_SUPABASE_URL!,
            serviceKey: process.env.SUPABASE_SERVICE_ROLE_KEY,
        });
    }
}

export { setupFileExplorer };
