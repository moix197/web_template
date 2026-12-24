import { resolve } from "path";
import type { Node } from "ts-morph";

// ---------------------------------------------------------------------------
// Export group classification (used by base-ui to split first-party vs shadcn)
// ---------------------------------------------------------------------------

export interface ExportGroup {
    name: string;
    label: string;
    /** Classify exports whose normalised sourceFile path contains this substring.
     *  Empty string is treated as the fallback / default group. */
    pathContains: string;
}

// ---------------------------------------------------------------------------
// Package registry entry
// ---------------------------------------------------------------------------

export interface PackageEntry {
    name: string;           // "@moix197/helpers"
    shortName: string;      // "helpers" (directory name under packages/)
    barrelPath: string;     // absolute path to index.ts
    category: "universal" | "backend" | "ui" | "payments" | "infra";
    description: string;
    exportGroups?: ExportGroup[];  // only for packages needing group classification (base-ui)
}

// ---------------------------------------------------------------------------
// Shared extraction interfaces (consumed by packageExtractor + packageLoader)
// ---------------------------------------------------------------------------

export interface RawExport {
    name: string;
    kind: "function" | "component" | "type" | "constant";
    node: Node;
    sourceFile: string;  // absolute path of the file where the declaration lives
}

export interface ParamDef {
    name: string;
    type: string;
    optional: boolean;
}

export interface FunctionSignature {
    name: string;
    params: ParamDef[];
    returnType: string;
    truncated?: boolean;  // true when params were capped at 10
}

export interface PropDefinition {
    name: string;
    type: string;
    optional: boolean;
    confidence?: "high" | "low";
}

// ---------------------------------------------------------------------------
// Static package manifest
// ---------------------------------------------------------------------------

const PACKAGES_ROOT = resolve(__dirname, "../../../../packages");

function barrel(shortName: string): string {
    return resolve(PACKAGES_ROOT, shortName, "index.ts");
}

export const PACKAGE_REGISTRY: PackageEntry[] = [
    // ---- Universal --------------------------------------------------------
    {
        name: "@moix197/helpers",
        shortName: "helpers",
        barrelPath: barrel("helpers"),
        category: "universal",
        description: "Universal utilities (getByPath, slugify, etc.) — safe in frontend AND backend.",
    },
    {
        name: "@moix197/i18n",
        shortName: "i18n",
        barrelPath: barrel("i18n"),
        category: "universal",
        description: "Internationalization helpers: translatable strings, locale storage, and validation message dictionaries. Safe in frontend AND backend.",
    },

    {
        name: "@moix197/product",
        shortName: "product",
        barrelPath: barrel("product"),
        category: "universal",
        description: "App-owned folder: this app's brand, sign-in panel and what it adds to core (settings.ts, server.ts). Core imports only its index, server, headers and theme.css.",
    },

    // ---- Backend ----------------------------------------------------------
    {
        name: "@moix197/server-helpers",
        shortName: "server-helpers",
        barrelPath: barrel("server-helpers"),
        category: "backend",
        description: "Backend-only utilities — imports mongoose/db/mailer. Never import in client components.",
    },
    {
        name: "@moix197/db",
        shortName: "db",
        barrelPath: barrel("db"),
        category: "backend",
        description: "Database CRUD helpers: addItemToDb, updateItemFromDb, getDataFromDb. Never use raw Mongoose.",
    },
    {
        name: "@moix197/mailer",
        shortName: "mailer",
        barrelPath: barrel("mailer"),
        category: "backend",
        description: "Email sending utilities. Backend-only.",
    },
    {
        name: "@moix197/queue",
        shortName: "queue",
        barrelPath: barrel("queue"),
        category: "backend",
        description: "Background jobs and scheduled tasks — BullMQ + Redis.",
    },
    {
        name: "@moix197/realtime-server",
        shortName: "realtime-server",
        barrelPath: barrel("realtime-server"),
        category: "backend",
        description: "WebSocket real-time layer using Socket.io. Runs as a separate process.",
    },
    {
        name: "@moix197/validation",
        shortName: "validation",
        barrelPath: barrel("validation"),
        category: "backend",
        description: "Form validation — validateValuesFromDataModelAndReturnOnlyValidOnes. Always call before writing to DB.",
    },
    {
        name: "@moix197/ai-email",
        shortName: "ai-email",
        barrelPath: barrel("ai-email"),
        category: "backend",
        description: "AI-powered email drafting and assistant utilities.",
    },
    {
        name: "@moix197/email-integrations",
        shortName: "email-integrations",
        barrelPath: barrel("email-integrations"),
        category: "backend",
        description: "Email provider integrations — IMAP/SMTP connections and sync.",
    },
    {
        name: "@moix197/ai",
        shortName: "ai",
        barrelPath: barrel("ai"),
        category: "backend",
        description: "Provider-agnostic AI service — classification, generation, and validation. Backend-only (wraps OpenAI).",
    },
    {
        name: "@moix197/next-server",
        shortName: "next-server",
        barrelPath: barrel("next-server"),
        category: "backend",
        description: "Backend handler primitives for Next.js routes.",
    },

    // ---- UI ---------------------------------------------------------------
    {
        name: "@moix197/base-ui",
        shortName: "base-ui",
        barrelPath: barrel("base-ui"),
        category: "ui",
        description: "Base UI component library (SolidButton, DrawerBasic, etc.). Use first before shadcn.",
        exportGroups: [
            // Specific group first; fallback (first-party) last with empty pathContains.
            {
                name: "shadcn-primitives",
                label: "Shadcn UI primitives — available via shadcn MCP tools",
                pathContains: "/src/components/ui/",
            },
            {
                name: "first-party",
                label: "First-party components and utilities",
                pathContains: "",  // fallback — matches everything not caught above
            },
        ],
    },
    {
        name: "@moix197/dashboard",
        shortName: "base-dashboard",
        barrelPath: barrel("base-dashboard"),
        category: "ui",
        description: "Dashboard UI components and hooks — useDashboardData, DashboardWidgets, etc.",
    },
    {
        name: "@moix197/notifications",
        shortName: "notifications",
        barrelPath: barrel("notifications"),
        category: "ui",
        description: "Notification hooks — useNotificationActions. Always use this, never useNotifications() or alert().",
    },
    {
        name: "@moix197/forms",
        shortName: "forms",
        barrelPath: barrel("forms"),
        category: "ui",
        description: "Config-driven form builder components.",
    },
    {
        name: "@moix197/book",
        shortName: "book",
        barrelPath: barrel("book"),
        category: "ui",
        description: "Booking UI components for scheduling and calendar interactions.",
    },
    {
        name: "@moix197/workspaces",
        shortName: "workspaces",
        barrelPath: barrel("workspaces"),
        category: "ui",
        description: "Workspace and multi-tenant UI components and context providers.",
    },
    {
        name: "@moix197/file_explorer",
        shortName: "filex_explorer",
        barrelPath: barrel("filex_explorer"),
        category: "ui",
        description: "Advanced file explorer UI component. No barrel — use via direct import.",
    },
    {
        name: "@moix197/text-editor",
        shortName: "text_editor",
        barrelPath: barrel("text_editor"),
        category: "ui",
        description: "Rich text editor component. No barrel — use via direct import.",
    },

    // ---- Payments ---------------------------------------------------------
    {
        name: "@moix197/payments",
        shortName: "payments",
        barrelPath: barrel("payments"),
        category: "payments",
        description: "Payment integrations (PayPal) — checkout flows and payment verification.",
    },

    // ---- Infra ------------------------------------------------------------
    {
        name: "@moix197/auth",
        shortName: "web_auth",
        barrelPath: barrel("web_auth"),
        category: "infra",
        description: "Auth utilities: JWT, OAuth, requireUserWithRole. Always call requireUserWithRole with all required params.",
    },
    {
        name: "@moix197/next-ui",
        shortName: "next-ui",
        barrelPath: barrel("next-ui"),
        category: "infra",
        description: "Next.js infrastructure helpers — apiHandler catches thrown errors and returns { err, message }.",
    },
    {
        name: "@moix197/pdf_handler",
        shortName: "pdf_handler",
        barrelPath: barrel("pdf_handler"),
        category: "infra",
        description: "PDF generation and handling utilities.",
    },
    {
        name: "@moix197/observability",
        shortName: "observability",
        barrelPath: barrel("observability"),
        category: "infra",
        description: "Structured logging, PII sanitization, circuit breaker, and duration tracking for the monorepo.",
    },
];
