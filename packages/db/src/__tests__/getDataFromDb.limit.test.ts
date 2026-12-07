import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("../../utils/connection", () => ({
    connectToDatabase: vi.fn(async () => ({})),
}));

import { getDataFromDb } from "../../server/crud";
import {
    DEFAULT_MAX_QUERY_LIMIT,
    resetQueryGuardWarnings,
} from "../../utils/queryGuards";

function makeModel(rows: unknown[] = []) {
    const chain: any = {};
    chain.sort = vi.fn(() => chain);
    chain.select = vi.fn(() => chain);
    chain.populate = vi.fn(() => chain);
    chain.skip = vi.fn(() => chain);
    chain.limit = vi.fn(() => chain);
    chain.lean = vi.fn().mockResolvedValue(rows);
    return { find: vi.fn(() => chain), chain };
}

function makeRows(n: number) {
    return Array.from({ length: n }, (_, i) => ({ seq: i, status: "active" }));
}

function read(tasks: ReturnType<typeof makeModel>, extra: object = {}) {
    return getDataFromDb({
        category: "tasks",
        data: { status: "active" },
        models: { tasks },
        ...extra,
    });
}

describe("getDataFromDb hard read cap", () => {
    let warn: ReturnType<typeof vi.spyOn>;

    beforeEach(() => {
        resetQueryGuardWarnings();
        warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    });

    afterEach(() => {
        vi.unstubAllEnvs();
        warn.mockRestore();
    });

    it("applies the default cap (+1 probe row) when no limit is passed", async () => {
        const tasks = makeModel();
        await read(tasks);
        expect(tasks.chain.limit).toHaveBeenCalledWith(DEFAULT_MAX_QUERY_LIMIT + 1);
    });

    it("leaves a caller limit within the cap untouched", async () => {
        const tasks = makeModel();
        await read(tasks, { limit: 25, skip: 50 });
        expect(tasks.chain.limit).toHaveBeenCalledWith(25);
        expect(tasks.chain.skip).toHaveBeenCalledWith(50);
    });

    it("clamps a caller limit above the cap", async () => {
        vi.stubEnv("DB_MAX_QUERY_LIMIT", "10");
        const tasks = makeModel();
        await read(tasks, { limit: 1000 });
        expect(tasks.chain.limit).toHaveBeenCalledWith(11);
    });

    it("truncates to the cap and warns once per category", async () => {
        vi.stubEnv("DB_MAX_QUERY_LIMIT", "3");
        const result = await read(makeModel(makeRows(4)));
        expect(result).toHaveLength(3);
        await read(makeModel(makeRows(4)));
        expect(warn).toHaveBeenCalledTimes(1);
        expect(warn.mock.calls[0][0]).toContain("tasks");
    });

    it("does not warn when the capped read fits", async () => {
        vi.stubEnv("DB_MAX_QUERY_LIMIT", "3");
        const result = await read(makeModel(makeRows(3)));
        expect(result).toHaveLength(3);
        expect(warn).not.toHaveBeenCalled();
    });

    it("unbounded: true skips the cap", async () => {
        vi.stubEnv("DB_MAX_QUERY_LIMIT", "3");
        const tasks = makeModel(makeRows(10));
        const result = await read(tasks, { unbounded: true });
        expect(tasks.chain.limit).not.toHaveBeenCalled();
        expect(result).toHaveLength(10);
        expect(warn).not.toHaveBeenCalled();
    });

    it.each(["abc", "0", "-5", "2.5"])(
        "falls back to the default for invalid DB_MAX_QUERY_LIMIT=%s",
        async (value) => {
            vi.stubEnv("DB_MAX_QUERY_LIMIT", value);
            const tasks = makeModel();
            await read(tasks);
            expect(tasks.chain.limit).toHaveBeenCalledWith(DEFAULT_MAX_QUERY_LIMIT + 1);
        },
    );
});
