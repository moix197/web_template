import { describe, it, expect } from "vitest";
import PwaLoginSessionModel from "../data/models/PwaLoginSession.model";
import { isTenantScopedModel } from "@moix197/db/server";

// Pre-auth, user-global rendezvous docs never carry a tenant, so the model must
// not look tenant-scoped (its by-_id writes would trip the strict tenant guard).
describe("PwaLoginSession model", () => {
    it("is not a tenant-scoped model", () => {
        expect(isTenantScopedModel(PwaLoginSessionModel)).toBe(false);
    });
});
