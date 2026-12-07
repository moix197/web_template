import type { DataRecord, IdLike } from "@moix197/helpers";
import type { MentionData } from "@moix197/text-editor";

/** A `comments` document as CommentList / CommentCard read it. */
export interface CommentRecord extends DataRecord {
    _id?: string;
    body?: string;
    mentions?: MentionData[];
    visibility?: string;
    createdBy?: IdLike;
    createdAt?: string | Date;
    createdByDisplay?: { name?: string; image?: string };
}

/** The signed-in membership as the comment components read it. */
export interface CommentUserTenant {
    _id?: IdLike;
    display?: { name?: string; image?: string };
}

/** The active tenant as sent back to /api/create and /api/update. */
export interface CommentActiveTenant extends DataRecord {
    _id?: string;
}

/**
 * A select option of the comments config as the dashboard context carries it:
 * `resolveConfigLocales` has already turned `{ en, es }` texts into strings.
 */
export interface ResolvedCommentOption {
    readonly value: string;
    readonly name: string;
}

export interface ResolvedCommentField {
    readonly name: string;
    /**
     * As a select field declares them: static rows (bare values or
     * `{ value, name }`), or a category name resolved at runtime.
     */
    readonly options?: string | readonly (string | ResolvedConfigOptionRow)[];
}

/** A static `{ value, name }` select option of a resolved config. */
export interface ResolvedConfigOptionRow {
    readonly value: string | boolean;
    readonly name: string;
}

/** The slice of the (locale-resolved) `comments` config the comment form and card read. */
export interface CommentsConfigView {
    readonly forms?: {
        readonly new?: readonly ResolvedCommentField[];
        readonly update?: { readonly values?: readonly ResolvedCommentField[] };
    };
}
