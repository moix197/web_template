/** Value builders of the hook engine (`buildValuesFromConfig`). */
import { describe, it, expect, vi } from "vitest";
import { buildValuesFromConfig } from "../../addValuesFromConfig";
import type { HookRead } from "../tenantPinnedRead";

vi.mock("@moix197/queue/server", () => ({
    QueueManager: { addJob: vi.fn().mockResolvedValue(undefined) },
}));

const TENANT = "64b7f0c2a1b2c3d4e5f60718";
const MEMBER_A = "64b7f0c2a1b2c3d4e5f60720";
const MEMBER_B = "64b7f0c2a1b2c3d4e5f60721";

describe("fromDbValues array enrichment (arrayField + matchKey)", () => {
    it("reads each referenced record from the named category and enriches the array items", async () => {
        const names: Record<string, string> = { [MEMBER_A]: "Ana", [MEMBER_B]: "Bea" };
        const getCb = vi.fn<HookRead>().mockImplementation(async ({ data }) => {
            const id = typeof data === "object" && data ? String(data._id) : "";
            return { _id: id, display: { name: names[id] } };
        });
        const output = await buildValuesFromConfig(
            {
                fromDbValues: [
                    {
                        name: "userTenants",
                        arrayField: "assignees",
                        matchKey: "subjectId",
                        valuesToUse: [{ key: "name", value: "display.name" }],
                    },
                ],
            },
            { tenantId: TENANT, assignees: [{ subjectId: MEMBER_A }, { subjectId: MEMBER_B }] },
            undefined,
            getCb,
            {},
        );
        expect(getCb).toHaveBeenCalledWith(expect.objectContaining({ category: "userTenants", data: { _id: MEMBER_A } }));
        expect(output.assignees).toEqual([
            { subjectId: MEMBER_A, name: "Ana" },
            { subjectId: MEMBER_B, name: "Bea" },
        ]);
    });
});

describe("modifiedValues with a dot-path name", () => {
    it("sets the nested field per run without mutating the shared staticValues literal", async () => {
        vi.useFakeTimers();
        try {
            const action = {
                staticValues: { meta: { trial: { isTrial: true } } },
                modifiedValues: [{ name: "meta.trial.startDate", rule: "now" as const }],
            };
            vi.setSystemTime(new Date("2026-03-01T10:00:00Z"));
            const first = await buildValuesFromConfig(action, { tenantId: TENANT });
            vi.setSystemTime(new Date("2026-03-05T10:00:00Z"));
            const second = await buildValuesFromConfig(action, { tenantId: TENANT });
            expect(first.meta).toEqual({ trial: { isTrial: true, startDate: new Date("2026-03-01T10:00:00Z") } });
            expect(second.meta).toEqual({ trial: { isTrial: true, startDate: new Date("2026-03-05T10:00:00Z") } });
            expect(action.staticValues).toEqual({ meta: { trial: { isTrial: true } } });
        } finally {
            vi.useRealTimers();
        }
    });
});
