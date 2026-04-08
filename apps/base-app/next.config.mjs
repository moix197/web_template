/** @type {import('next').NextConfig} */
import path from "path";
import { fileURLToPath } from "url";
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const nextConfig = {
    output: "standalone", // Enable standalone output for Docker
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

    webpack: (config, { isServer, webpack: wp }) => {
        // Ignore MongoDB optional dependencies that cause warnings
        // These are optional native dependencies that MongoDB uses for performance
        // but aren't required for basic functionality
        config.plugins.push(
            new wp.IgnorePlugin({
                resourceRegExp:
                    /^(aws4|kerberos|snappy|mongodb-client-encryption|@mongodb-js\/zstd|socks)$/,
            })
        );

        // Externalize BullMQ and ioredis on server side to prevent webpack bundling warnings
        if (isServer) {
            config.externals = [
                ...(config.externals || []),
                ({ request }, callback) => {
                    if (
                        request === 'bullmq' ||
                        request === 'ioredis' ||
                        request === 'googleapis' ||
                        request === 'google-auth-library' ||
                        request === 'gcp-metadata'
                    ) {
                        return callback(null, `commonjs ${request}`);
                    }
                    callback();
                },
            ];
        }

        return config;
    },
};

export default nextConfig;
