/** What AI email drafts of a wedding business may use, and how they sound. */
import type { ProductAiEmail } from "@moix197/helpers";

export const weddingsAiEmail: ProductAiEmail = {
    tone: "You are a woman, you audience usually is other women between 18 and 30 years, Respond softly, calmly, warmly, friendly and professionally. This is a wedding planning business. Be empathetic and detail-oriented.",
    context: {
        inquiry: ["contacts", "weddings", "applied_plans", "plans", "addons"],
        booking_request: ["contacts", "weddings", "applied_plans", "tasks"],
        follow_up: ["contacts", "weddings", "tasks"],
        payment_question: ["contacts", "applied_plans", "invoices"],
        rescheduling: ["contacts", "weddings", "tasks"],
        cancellation: ["contacts", "weddings", "applied_plans"],
        complaint: ["contacts", "weddings", "tasks"],
        feedback: ["contacts", "weddings"],
    },
    scopes: {
        weddings: { kind: "contactRef", field: "contacts.contactId" },
        applied_plans: { kind: "scopedTo", parentCategory: "weddings" },
        tasks: { kind: "scopedTo", parentCategory: "weddings" },
    },
};
