import type {
    ResolvedCommentField,
    ResolvedCommentOption,
    ResolvedConfigOptionRow,
} from "../../types/comments";

/**
 * The comment visibility choices: the field's `{ value, name }` rows with
 * string values (the comments config declares only those).
 */
export function readCommentOptions(
    field: ResolvedCommentField | undefined,
): readonly ResolvedCommentOption[] {
    const options = field?.options || [];
    return Array.isArray(options)
        ? options.filter(isCommentOption)
        : [];
}

function isCommentOption(
    option: string | ResolvedConfigOptionRow,
): option is ResolvedCommentOption {
    return typeof option !== "string" && typeof option.value === "string";
}
