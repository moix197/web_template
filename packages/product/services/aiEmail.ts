/** What AI email drafts may use, and how they sound. Only records of the customer who wrote the email. */
import type { ProductAiEmail } from "@moix197/helpers";

export const servicesAiEmail: ProductAiEmail = {
    tone: "Friendly, short and clear.",
    context: {
        inquiry: ["contacts", "plans", "addons"],
        booking_request: ["contacts", "orders", "visits"],
        follow_up: ["contacts", "orders", "visits"],
        payment_question: ["contacts", "orders", "invoices"],
        rescheduling: ["contacts", "orders", "visits"],
    },
    scopes: {
        orders: { kind: "contactRef", field: "customer" },
        visits: { kind: "scopedTo", parentCategory: "orders" },
    },
};
