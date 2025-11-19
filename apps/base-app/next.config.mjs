/** @type {import('next').NextConfig} */
import path from "path";
import { fileURLToPath } from "url";
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const nextConfig = {
    // Enable instrumentation for one-time server initialization
    experimental: {
        instrumentationHook: true,
    },
    transpilePackages: [
        "@moix197/dashboard",
        "@moix197/base-ui",
        "@moix197/book",
        "@moix197/db",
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
        domains: ["rojdgmekxxsgaheyuzhz.supabase.co"],
    },
    //reactStrictMode: false,
    outputFileTracingRoot: path.join(__dirname, "../../"),
};

export default nextConfig;
