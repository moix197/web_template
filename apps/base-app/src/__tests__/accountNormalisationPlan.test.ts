import { describe, it, expect } from "vitest";
import { planAccountNormalisation } from "../lib/accountNormalisationPlan";

const ID = (n: number) => `64b0000000000000000000${String(n).padStart(2, "0")}`;

describe("planAccountNormalisation (normalize-user-accounts script)", () => {
    it("plans a rewrite for a non-colliding mixed-case account and reports collisions", () => {
        const plan = planAccountNormalisation([
            { _id: ID(1), account: "Solo@X.com" },
            { _id: ID(2), account: "bob@x.com" },
            { _id: ID(3), account: " BOB@x.com" },
            { _id: ID(4), account: "fine@x.com" },
        ]);

        expect(plan.rewrites).toEqual([{ userId: ID(1), from: "Solo@X.com", to: "solo@x.com" }]);
        expect(plan.collisions).toEqual([{ normalized: "bob@x.com", userIds: [ID(2), ID(3)] }]);
    });

    it("is idempotent: nothing to do once every account is normalised", () => {
        const plan = planAccountNormalisation([
            { _id: ID(1), account: "solo@x.com" },
            { _id: ID(2), account: "fine@x.com" },
        ]);
        expect(plan).toEqual({ collisions: [], rewrites: [] });
    });

    it("ignores rows without a string account", () => {
        expect(planAccountNormalisation([{ _id: ID(1) }, { _id: ID(2), account: null }])).toEqual({
            collisions: [],
            rewrites: [],
        });
    });
});
