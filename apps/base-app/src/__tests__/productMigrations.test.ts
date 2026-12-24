import { describe, expect, it, vi } from "vitest";
import type { ProductMigration, ProductTaskContext } from "@moix197/helpers";
import { combineMigrations } from "@/migrations/combineMigrations";
import { migrations } from "@/migrations";

// Databases remember these: a changed one would run again
const CORE_IDS = ["2026-12-14-unset-comment-emails", "2026-12-23-notification-dedup-index", "2026-12-23-store-provider-subscription-ids", "2026-12-24-move-reserved-workspace-addresses", "2026-12-24-save-sold-plan-contents", "2026-12-25-plan-invoice-per-customer"];
const context = { models: {}, model: vi.fn() } satisfies ProductTaskContext;
const core = [{ id: "2026-01-01-core", up: async () => undefined }];
const own = (id: string): ProductMigration => ({ id, up: vi.fn(async () => undefined) });

describe("product migrations", () => {
    it("come after core's, in the order given, and get the data models", async () => {
        const first = own("product-2026-02-01-first");
        const list = combineMigrations(core, [first, own("product-2025-01-01-second")], () => context);
        expect(list.map(({ id }) => id)).toEqual(["2026-01-01-core", "product-2026-02-01-first", "product-2025-01-01-second"]);
        expect(list[0]).toBe(core[0]);
        await list[1]!.up();
        expect(first.up).toHaveBeenCalledWith(context);
    });

    it.each(["2026-01-01-core", "2026-02-01-no-prefix", "product-", "product-later", "Product-2026-02-01-x", "product-2026-02-01-x y", " product-2026-02-01-x"])(
        "startup stops on the id %j", (id) => {
            expect(() => combineMigrations(core, [own(id)], () => context)).toThrow(/must look like product-/);
        });

    it("startup stops on the same id twice", () => {
        const twice = own("product-2026-02-01-x");
        expect(() => combineMigrations(core, [twice, twice], () => context)).toThrow(/used twice/);
    });

    it("core's own ids stay as shipped (databases remember them) and never take the prefix", () => {
        const ids = migrations.map(({ id }) => id).filter((id) => !id.startsWith("product-"));
        expect(ids.slice(0, CORE_IDS.length)).toEqual(CORE_IDS);
        expect(ids.every((id) => /^\d{4}-\d{2}-\d{2}-/.test(id))).toBe(true);
    });
});
