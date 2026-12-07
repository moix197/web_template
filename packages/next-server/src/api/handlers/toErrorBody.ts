/** Public part of a sanitized error: `message`, plus `code` only when the error carries one. */
export function toErrorBody(sanitized: { message: string; code?: string }): {
    message: string;
    code?: string;
} {
    return sanitized.code
        ? { message: sanitized.message, code: sanitized.code }
        : { message: sanitized.message };
}
