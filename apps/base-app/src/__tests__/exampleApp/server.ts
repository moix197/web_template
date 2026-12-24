/** The example app's server settings: roles, stored fields, what can be paid for and AI email. See `settings.ts`. */
import type { ProductModel, ProductRole, ProductServerSettings } from "@moix197/helpers";

const DASHBOARD = ["tenants:read", "userTenants:read", "filterPresets:*", "userPreferences:*"];

/** Works on repairs without owning the shop. */
const coordinator: ProductRole = {
    key: "coordinator",
    label: "Coordinator",
    rank: 60,
    permissions: [
        ...DASHBOARD, "repairs:read", "repairs:update", "appointments:*", "inspections:read", "inspections:update",
        "contacts:create", "contacts:read", "contacts:update", "memberships:*", "notifications:*", "fileSystem:*", "comments:*", "plans:read", "addons:read",
    ],
};

/** Sees the appointments it takes part in: limited fields, and files and comments of a appointment only. */
const technician: ProductRole = {
    key: "technician",
    label: "Technician",
    rank: 30,
    permissions: [...DASHBOARD, "appointments:read", "memberships:read", "notifications:read", "notifications:update", "comments:*"],
    fieldPermissions: {
        repairs: { read: ["title", "seqId", "_id"] },
        appointments: { read: ["title", "status", "scope", "scopeId", "seqId", "_id"], update: ["status"] },
        fileSystem: { read: { appointments: ["*"], inspections: [] } },
        comments: { create: { appointments: ["*"] }, read: { appointments: ["*"] }, update: { appointments: ["*"] }, delete: { appointments: ["*"] } },
    },
};

/** What a technician has, limits included, through inheritance. */
const apprentice: ProductRole = {
    key: "apprentice",
    label: "Apprentice",
    rank: 20,
    inherits: ["technician"],
    permissions: ["addons:read"],
};

const cashier: ProductRole = { key: "cashier", label: "Cashier", rank: 40, permissions: [...DASHBOARD, "plans:read"] };

const childOfRepair = { scope: { type: "String" }, scopeId: { type: "ObjectId" }, repairTitle: { type: "String" }, notes: { type: "String" } };

const models = {
    repairs: {
        fields: {
            title: { type: "String" },
            customer: { type: "ObjectId" },
            customerDisplay: { name: "String" },
            status: { type: "String" },
            dueAt: { type: "Date" },
            receivedAt: { type: "Date" },
            createdBy: { type: "ObjectId" },
            visibility: { type: "String" },
            documentReferences: { contract: { fileId: "ObjectId", name: "String" } },
        },
        indexes: [{ fields: { status: 1 } }],
    },
    appointments: { fields: { ...childOfRepair, title: { type: "String" }, status: { type: "String" }, visibility: { type: "String" } }, indexes: [{ fields: { scopeId: 1 } }] },
    inspections: { fields: { ...childOfRepair, result: { type: "String" }, estimate: { type: "Number" }, visibility: { type: "String" } } },
} satisfies Record<string, ProductModel>;

export const serverSettings = {
    roles: { workshop: [coordinator, technician, apprentice], kiosk: [cashier] },
    models,
    planFields: { includedInspections: [{ kind: { type: "String" }, times: { type: "Number", default: 1 } }] },
    payments: { checkoutParents: { Repair: "repairs" }, recordParents: ["repairs"] },
    aiEmail: {
        workshop: {
            tone: "Short and practical.",
            context: { inquiry: ["contacts", "repairs", "plans"], follow_up: ["contacts", "repairs", "appointments"] },
            scopes: { repairs: { kind: "contactRef", field: "customer" }, appointments: { kind: "scopedTo", parentCategory: "repairs" } },
        },
    },
} satisfies ProductServerSettings;
