import type { Migration } from "@moix197/db/server";

/** The `updateMany` slice of the Comment model the migration needs (injected for tests). */
export interface CommentEmailsModel {
    updateMany(
        filter: Record<string, unknown>,
        update: Record<string, unknown>,
        options: { strict: false },
    ): PromiseLike<unknown>;
}

/**
 * Removes stored user emails from comments (both are readable by every reader
 * of the comment). System migration over all tenants: the filters are fixed
 * and only match documents that still hold the field, so a re-run is a no-op.
 * `strict: false` because the paths are no longer in the schema, and Mongoose
 * would otherwise drop them from the `$unset`. Two updates: `$[]` fails on a
 * document without a `mentions` array.
 * Runtime: two server-side updateMany calls with no per-document round trips,
 * well inside the 60 s invocation for typical comment collections. The fields
 * are not indexed, so each call scans `comments`. If one is too large, follow
 * the registry rule: split it over several migrations, or move it to a queue job.
 */
export function unsetCommentEmailsMigration(getModel: () => CommentEmailsModel): Migration {
    return {
        id: "2026-12-14-unset-comment-emails",
        up: async () => {
            const model = getModel();
            await model.updateMany(
                { "mentions.display.email": { $exists: true } },
                { $unset: { "mentions.$[].display.email": "" } },
                { strict: false },
            );
            await model.updateMany(
                { "createdByDisplay.email": { $exists: true } },
                { $unset: { "createdByDisplay.email": "" } },
                { strict: false },
            );
        },
    };
}
