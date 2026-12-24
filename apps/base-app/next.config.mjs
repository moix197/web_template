/** @type {import('next').NextConfig} */
import path from "path";
import { fileURLToPath } from "url";
import { headers as productHeaders } from "@moix197/product/headers";
import { getImageRemotePatterns } from "./imageRemotePatterns.mjs";
import { mergeHeaders } from "./productHeaders.mjs";
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const isProd = process.env.NODE_ENV === "production";

// Report-only: observe violations in the browser console / report endpoint
// before promoting to an enforcing `Content-Security-Policy` (see README).
const cspReportOnly = [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline' https://www.paypal.com https://www.sandbox.paypal.com https://sdk.mercadopago.com https://www.mercadopago.com",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "font-src 'self' data:",
    "connect-src 'self' https: wss:",
    "frame-src 'self' https://www.paypal.com https://www.sandbox.paypal.com https://*.supabase.co https://www.youtube.com https://player.vimeo.com blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
].join("; ");

const securityHeaders = [
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    { key: "X-Frame-Options", value: "DENY" },
    // Enforced subset only; the full policy stays report-only below.
    { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
    {
        key: "Permissions-Policy",
        value: "camera=(), microphone=(), geolocation=(), payment=(self), usb=()",
    },
    { key: "Content-Security-Policy-Report-Only", value: cspReportOnly },
    ...(isProd
        ? [
              {
                  key: "Strict-Transport-Security",
                  value: "max-age=63072000; includeSubDomains",
              },
          ]
        : []),
];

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
        remotePatterns: getImageRemotePatterns(process.env),
    },
    async headers() {
        return [{ source: "/:path*", headers: mergeHeaders(securityHeaders, productHeaders) }];
    },
    // The app's icons live in its own `public/product/`; their public addresses stay the usual ones.
    async rewrites() {
        return [
            { source: "/favicon.ico", destination: "/product/favicon.ico" },
            { source: "/icons/:path*", destination: "/product/icons/:path*" },
        ];
    },
    //reactStrictMode: false,
    outputFileTracingRoot: path.join(__dirname, "../../"),

    serverExternalPackages: [
        "bullmq",
        "ioredis",
        "googleapis",
        "google-auth-library",
        "gcp-metadata",
        "pdf-parse-new",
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
