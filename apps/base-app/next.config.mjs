/** @type {import('next').NextConfig} */
import path from "path";
import { fileURLToPath } from "url";
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const nextConfig = {
    // Standalone output is for the Docker image; Vercel uses its own output format
    output: process.env.VERCEL ? undefined : "standalone",
    transpilePackages: [
        "@moix197/dashboard",
        "@moix197/base-ui",
        "@moix197/book",
        "@moix197/file_explorer",
        "@moix197/auth",
        "@moix197/forms",
        "@moix197/next-ui",
        "@moix197/notifications",
        "@moix197/validation",
        "@moix197/text-editor",
        "@moix197/helpers",
        "@moix197/workspaces",
    ],
    images: {
        remotePatterns: [
            {
                protocol: "https",
                hostname: "rojdgmekxxsgaheyuzhz.supabase.co",
            },
        ],
    },
    //reactStrictMode: false,
    outputFileTracingRoot: path.join(__dirname, "../../"),

    serverExternalPackages: [
        "bullmq",
        "ioredis",
        "googleapis",
        "google-auth-library",
        "gcp-metadata",
    ],

    // Stub out MongoDB optional native deps at resolve time.
    // These are optional native modules (not installed in our containers);
    // aliasing them to an empty module is the Turbopack-equivalent of
    // webpack's IgnorePlugin — the require resolves to {} at compile time
    // and never touches the missing package at runtime.
    turbopack: {
        resolveAlias: {
            aws4: "./src/stubs/empty.js",
            kerberos: "./src/stubs/empty.js",
            snappy: "./src/stubs/empty.js",
            "mongodb-client-encryption": "./src/stubs/empty.js",
            "@mongodb-js/zstd": "./src/stubs/empty.js",
            socks: "./src/stubs/empty.js",
        },
    },
};

export default nextConfig;
