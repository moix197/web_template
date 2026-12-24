/**
 * Every category the shipped AI email settings read has a rule that limits it
 * to the sender: a category without one is never read, so drafts would miss it.
 */
import { expect, it } from "vitest";
import { DEFAULT_CONTEXT_SCOPES } from "@moix197/ai-email/server";
import aiEmailConfig from "@/data/config/aiEmailConfig";

const categories = Object.values(aiEmailConfig.contextCategories).flatMap((byIntent) => Object.values(byIntent).flat());

it("has a sender rule for each category", () => {
    expect([...new Set(categories)].filter((category) => !(category in DEFAULT_CONTEXT_SCOPES))).toEqual([]);
});

// Core's own categories, whichever industries the app ships.
it.each(["contacts", "applied_plans", "tasks", "invoices", "plans", "addons"])("has a rule for %s", (category) => {
    expect(DEFAULT_CONTEXT_SCOPES[category]).toBeDefined();
});
