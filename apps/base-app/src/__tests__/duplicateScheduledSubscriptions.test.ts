import { describe, it, expect } from "vitest";
import {
    findDuplicateScheduledSubscriptions,
    formatDuplicateScheduledReport,
} from "@/lib/duplicateScheduledSubscriptions";

const SYSTEM = "64b000000000000000000001";
const PARENT_A = "64b0000000000000000000aa";
const PARENT_B = "64b0000000000000000000bb";

const makeRow = (id: string, parent: string) => ({ _id: id, tenantId: SYSTEM, parent_id: parent });

describe("findDuplicateScheduledSubscriptions", () => {
    it("reports only tenant+parent pairs with more than one scheduled row", () => {
        const groups = findDuplicateScheduledSubscriptions([
            makeRow("s1", PARENT_A),
            makeRow("s2", PARENT_A),
            makeRow("s3", PARENT_B),
        ]);
        expect(groups).toEqual([{ tenantId: SYSTEM, parentId: PARENT_A, subscriptionIds: ["s1", "s2"] }]);
        expect(formatDuplicateScheduledReport(groups)[1]).toContain("s1, s2");
    });

    it("reports nothing when every pair is unique", () => {
        const groups = findDuplicateScheduledSubscriptions([makeRow("s1", PARENT_A), makeRow("s3", PARENT_B)]);
        expect(groups).toEqual([]);
        expect(formatDuplicateScheduledReport(groups)).toEqual([expect.stringContaining("can build")]);
    });
});
