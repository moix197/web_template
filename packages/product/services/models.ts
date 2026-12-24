/** What each category stores. Core adds the workspace, the number, the dates and their indexes. */
import type { ProductModel, ProductServerSettings } from "@moix197/helpers";

export const servicesModels: Readonly<Record<string, ProductModel>> = {
    orders: {
        fields: {
            title: { type: "String", required: true },
            customer: { type: "ObjectId" },
            customerDisplay: { name: "String" },
            status: { type: "String", default: "active" },
            dueAt: { type: "Date" },
            notes: { type: "String" },
        },
        indexes: [{ fields: { status: 1 } }],
    },
    visits: {
        fields: {
            scope: { type: "String" },
            scopeId: { type: "ObjectId" },
            orderTitle: { type: "String" },
            // Set by core on what a plan creates
            projectTitle: { type: "String" },
            title: { type: "String", required: true },
            scheduledAt: { type: "Date" },
            status: { type: "String", default: "pending" },
            notes: { type: "String" },
        },
        indexes: [{ fields: { scopeId: 1 } }, { fields: { scheduledAt: 1 } }],
    },
};

/** What a plan stores for the lists of `extras.ts`. */
export const servicesPlanFields: ProductServerSettings["planFields"] = {
    includedVisits: [{ title: { type: "String", required: true }, times: { type: "Number", default: 1 } }],
};
