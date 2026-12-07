/** Message of a caught value, or "Unknown error" when it carries none. */
export function getErrorMessage(error: unknown): string {
    const message =
        typeof error === "object" && error !== null && "message" in error
            ? error.message
            : undefined;
    return (typeof message === "string" && message) || "Unknown error";
}
