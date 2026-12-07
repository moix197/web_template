/**
 * Sequential write path of `runConfigActions` (one operation, or no
 * `transactionCb`): reached by triggered / gated update hooks and
 * triggerParentHooks.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import type { HookAction } from "@moix197/helpers";
import { runConfigActions } from "../../addValuesFromConfig";
import type { HookUserContext, HookWrite } from "../hookEngineTypes";
import type { HookRead } from "../tenantPinnedRead";

vi.mock("@moix197/queue/server", () => ({
    QueueManager: { addJob: vi.fn().mockResolvedValue(undefined) },
}));

const TENANT = "64b7f0c2a1b2c3d4e5f60718";
const ITEM = "64b7f0c2a1b2c3d4e5f60730";
const INSERTED = "64b7f0c2a1b2c3d4e5f60731";

const user: HookUserContext = {
    userTenant: { _id: "64b7f0c2a1b2c3d4e5f60720", tenantId: { _id: TENANT, industry: "weddings" } },
};
const models = { tasks: {}, projects: {}, weddings: {} };

function makeValues(overrides: Record<string, unknown> = {}) {
    return { _id: ITEM, tenantId: TENANT, status: "todo", ...overrides };
}

function runSequential(config: HookAction[], cb: HookWrite) {
    return runConfigActions({
        config,
        values: makeValues(),
        user,
        cb,
        getCb: vi.fn<HookRead>(),
        models,
    });
}

beforeEach(() => {
    vi.clearAllMocks();
});

describe("sequential insert keeps the action's modelKey", () => {
    it("passes modelKey to cb for a single newItem", async () => {
        const cb = vi.fn<HookWrite>().mockResolvedValue({ _id: INSERTED, tenantId: TENANT });
        await runSequential(
            [
                {
                    type: "newItem",
                    category: "wedding_videography_tasks",
                    modelKey: "tasks",
                    staticValues: { status: "todo" },
                },
            ],
            cb,
        );
        expect(cb).toHaveBeenCalledTimes(1);
        expect(cb).toHaveBeenCalledWith(
            expect.objectContaining({ category: "wedding_videography_tasks", modelKey: "tasks" }),
        );
    });
});
