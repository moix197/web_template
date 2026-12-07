import { isRecord } from "@moix197/helpers";

/** Non-empty `message` of a thrown value, when it carries one. */
export function thrownMessage(err: unknown): string | undefined {
    return isRecord(err) && typeof err.message === "string" && err.message
        ? err.message
        : undefined;
}
