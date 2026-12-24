/** The shoot-session model's own validation and number hook (core's: `seqIdValidateHooks.test.ts`). */
import { describe, it, expect, vi, beforeEach } from "vitest";
import mongoose from "mongoose";

const { getNextSeqId } = vi.hoisted(() => ({ getNextSeqId: vi.fn() }));

vi.mock("../../../../../packages/db/utils/seqId", async (importOriginal) => {
    const actual = await importOriginal<typeof import("../../../../../packages/db/utils/seqId")>();
    return { ...actual, getNextSeqId };
});

// Load the registry first: model files import it back, and loading one of them first leaves the registry with undefined entries.
import "@/data/models/models";
import ShootSession from "@/data/models/ShootSession.model";

const TENANT = new mongoose.Types.ObjectId();

function makeShootSession(overrides: Record<string, unknown> = {}) {
    return new ShootSession({
        tenantId: TENANT,
        scope: "weddings",
        scopeId: new mongoose.Types.ObjectId(),
        kind: "ceremony",
        ...overrides,
    });
}

beforeEach(() => {
    getNextSeqId.mockReset();
});

describe("ShootSession validate hooks", () => {
    it("assigns the seqId and computes aggregates", async () => {
        getNextSeqId.mockResolvedValue(7);
        const session = makeShootSession();

        await session.validate();

        expect(session.seqId).toBe(7);
        expect(session.totalHours).toBe(0);
    });

    it("rejects with the wrapped message when getNextSeqId fails", async () => {
        getNextSeqId.mockRejectedValue(new Error("boom"));

        await expect(makeShootSession().validate()).rejects.toThrow(
            "Failed to generate seqId for shoot session: boom",
        );
    });
});
