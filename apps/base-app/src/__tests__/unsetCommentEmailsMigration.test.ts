import { describe, it, expect, vi } from "vitest";
import { unsetCommentEmailsMigration } from "@/migrations/unsetCommentEmails";
import { migrations } from "@/migrations";

function makeModel(updateMany = vi.fn().mockResolvedValue({ modifiedCount: 0 })) {
    return { updateMany };
}

describe("2026-12-14-unset-comment-emails migration", () => {
    it("is registered with a YYYY-MM-DD-slug id", () => {
        expect(migrations.map((m) => m.id)).toContain("2026-12-14-unset-comment-emails");
        expect(unsetCommentEmailsMigration(() => makeModel()).id).toMatch(/^\d{4}-\d{2}-\d{2}-[a-z0-9-]+$/);
    });

    it("unsets mention and author emails only on documents that still hold them, bypassing schema strict mode", async () => {
        const model = makeModel();
        await unsetCommentEmailsMigration(() => model).up();
        expect(model.updateMany).toHaveBeenCalledTimes(2);
        expect(model.updateMany).toHaveBeenNthCalledWith(
            1,
            { "mentions.display.email": { $exists: true } },
            { $unset: { "mentions.$[].display.email": "" } },
            { strict: false },
        );
        expect(model.updateMany).toHaveBeenNthCalledWith(
            2,
            { "createdByDisplay.email": { $exists: true } },
            { $unset: { "createdByDisplay.email": "" } },
            { strict: false },
        );
    });

    it("is idempotent: a re-run issues the same field-guarded updates and sets nothing", async () => {
        const model = makeModel();
        const migration = unsetCommentEmailsMigration(() => model);
        await migration.up();
        await migration.up();
        expect(model.updateMany).toHaveBeenCalledTimes(4);
        for (const [, update] of model.updateMany.mock.calls) {
            expect(Object.keys(update)).toEqual(["$unset"]);
        }
    });

    it("propagates a failed update so the run is marked failed (and the second update is skipped)", async () => {
        const model = makeModel(vi.fn().mockRejectedValueOnce(new Error("boom")));
        await expect(unsetCommentEmailsMigration(() => model).up()).rejects.toThrow("boom");
        expect(model.updateMany).toHaveBeenCalledTimes(1);
    });
});
