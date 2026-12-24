/** What the plan stores for the lists of `extras.ts`. */
export const weddingsPlanFields = {
    includedSessions: [
        {
            label: { type: "String" },
            kind: { type: "String", required: true },
            count: { type: "Number", default: 1 },
        },
    ],
    includedDeliverables: [
        {
            deliverableId: { type: "ObjectId", ref: "Deliverable" },
            name: { type: "String" },
        },
    ],
};
