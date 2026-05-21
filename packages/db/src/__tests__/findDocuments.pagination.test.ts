/**
 * Phase 1 unit tests for the `findDocuments` Mongoose chain.
 *
 * These tests pin down the exact shape of the query chain produced by
 * `findDocuments` so a future refactor cannot silently regress the
 * pagination contract:
 *   - When `limit`/`skip` are absent, the chain must be byte-identical
 *     to the pre-pagination behavior (no `.skip(0)`, no `.limit(undefined)`).
 *   - When provided, `.skip` must be appended before `.limit`.
 *   - `skip: 0` and `limit: 0` are no-ops at the DB layer per the
 *     `value !== undefined && value > 0` guard.
 *
 * `connectToDatabase` is stubbed so the tests never touch a real DB.
 */
import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("../../utils/connection", () => ({
    connectToDatabase: vi.fn().mockResolvedValue(undefined),
}));

import { findDocuments } from "../../utils/crud";

interface ChainSpy {
    sort: ReturnType<typeof vi.fn>;
    select: ReturnType<typeof vi.fn>;
    populate: ReturnType<typeof vi.fn>;
    skip: ReturnType<typeof vi.fn>;
    limit: ReturnType<typeof vi.fn>;
    lean: ReturnType<typeof vi.fn>;
}

function createChainSpy(): ChainSpy {
    const chain: any = {};
    chain.sort = vi.fn().mockReturnValue(chain);
    chain.select = vi.fn().mockReturnValue(chain);
    chain.populate = vi.fn().mockReturnValue(chain);
    chain.skip = vi.fn().mockReturnValue(chain);
    chain.limit = vi.fn().mockReturnValue(chain);
    chain.lean = vi.fn().mockResolvedValue([]);
    return chain;
}

function createModelStub(chain: ChainSpy) {
    return { find: vi.fn().mockReturnValue(chain) };
}

describe("findDocuments — pagination chain shape", () => {
    let chain: ChainSpy;
    let model: ReturnType<typeof createModelStub>;

    beforeEach(() => {
        chain = createChainSpy();
        model = createModelStub(chain);
    });

    it("no-arg call produces identical chain (no skip/limit appended)", async () => {
        await findDocuments(model, { tenantId: "t1" }, {});

        expect(model.find).toHaveBeenCalledWith({ tenantId: "t1" });
        expect(chain.sort).not.toHaveBeenCalled();
        expect(chain.select).not.toHaveBeenCalled();
        expect(chain.populate).not.toHaveBeenCalled();
        expect(chain.skip).not.toHaveBeenCalled();
        expect(chain.limit).not.toHaveBeenCalled();
        expect(chain.lean).toHaveBeenCalledTimes(1);
    });

    it("limit only: chain includes .limit(N), no .skip", async () => {
        await findDocuments(model, {}, {}, undefined, undefined, 10);

        expect(chain.limit).toHaveBeenCalledTimes(1);
        expect(chain.limit).toHaveBeenCalledWith(10);
        expect(chain.skip).not.toHaveBeenCalled();
        expect(chain.sort).not.toHaveBeenCalled();
        expect(chain.select).not.toHaveBeenCalled();
        expect(chain.populate).not.toHaveBeenCalled();
    });

    it("skip only: chain includes .skip(N), no .limit", async () => {
        await findDocuments(
            model,
            {},
            {},
            undefined,
            undefined,
            undefined,
            20,
        );

        expect(chain.skip).toHaveBeenCalledTimes(1);
        expect(chain.skip).toHaveBeenCalledWith(20);
        expect(chain.limit).not.toHaveBeenCalled();
        expect(chain.sort).not.toHaveBeenCalled();
        expect(chain.select).not.toHaveBeenCalled();
        expect(chain.populate).not.toHaveBeenCalled();
    });

    it("skip + limit: .skip called before .limit", async () => {
        await findDocuments(model, {}, {}, undefined, undefined, 10, 20);

        expect(chain.skip).toHaveBeenCalledTimes(1);
        expect(chain.limit).toHaveBeenCalledTimes(1);
        expect(chain.skip).toHaveBeenCalledWith(20);
        expect(chain.limit).toHaveBeenCalledWith(10);

        const skipOrder = chain.skip.mock.invocationCallOrder[0];
        const limitOrder = chain.limit.mock.invocationCallOrder[0];
        expect(skipOrder).toBeLessThan(limitOrder);
    });

    it("skip:0 is treated as no-op (not forwarded to chain)", async () => {
        await findDocuments(model, {}, {}, undefined, undefined, undefined, 0);

        expect(chain.skip).not.toHaveBeenCalled();
    });

    it("limit:0 is treated as no-op (not forwarded to chain)", async () => {
        await findDocuments(model, {}, {}, undefined, undefined, 0);

        expect(chain.limit).not.toHaveBeenCalled();
    });
});
