import { describe, it, expect } from "vitest";
import UserModel from "../data/models/Users.model";
import { legacyAccountFilter } from "../lib/userAccountResolver";

describe("users.account normalisation", () => {
    // Regression: account was stored as typed, so new rows could be mixed-case.
    it("stores new accounts trimmed and lowercase", () => {
        const user = new UserModel({ account: "  Bob@X.COM ", name: "bob" });
        expect(user.get("account")).toBe("bob@x.com");
    });

    it("loads a legacy mixed-case document unchanged (setters do not run on reads)", () => {
        const legacy = UserModel.hydrate({ _id: "64b000000000000000000001", account: "Bob@X.com", name: "bob" });
        expect(legacy.get("account")).toBe("Bob@X.com");
    });

    it("lowercases a string query value but leaves the legacy $regex filter alone", () => {
        const exact = UserModel.find({ account: "Bob@X.com" });
        exact.cast(UserModel);
        expect(exact.getFilter()).toEqual({ account: "bob@x.com" });

        const legacy = UserModel.find(legacyAccountFilter("bob@x.com"));
        legacy.cast(UserModel);
        expect(legacy.getFilter()).toEqual(legacyAccountFilter("bob@x.com"));
    });
});
