/** The leads ("interests") index starts with the workspace, as declared; the database side is in `../integration/product/`. */
import { describe, expect, it, vi } from "vitest";
import { interestModel } from "../../../../../packages/product/weddings/models/Interest.model";

const Interest = interestModel({ nextSeqId: vi.fn(), acceptUnpickedRecords: vi.fn() });

const declares = (keys: Record<string, number>) => Interest.schema.indexes().some(([spec]) => JSON.stringify(spec) === JSON.stringify(keys));

describe("Interest model: compound index is tenantId-first", () => {
    it("declares { tenantId: 1, status: 1 }", () => {
        expect(declares({ tenantId: 1, status: 1 })).toBe(true);
    });

    it("does NOT declare the legacy { status: 1, tenantId: 1 }", () => {
        expect(declares({ status: 1, tenantId: 1 })).toBe(false);
    });
});
