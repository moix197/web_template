import type { IncomingEmail } from "@moix197/email-integrations";

type StoredFrom = IncomingEmail["from"] | undefined;

/** `from.email` of a stored email; undefined when `from` is a bare address string. */
export function fromEmailField(from: StoredFrom): string | undefined {
    return typeof from === "string" ? undefined : from?.email;
}

/** Sender address: `from.email`, or `from` itself when stored as a bare string. */
export function senderAddressOf(from: StoredFrom): string {
    return fromEmailField(from) ?? (typeof from === "string" ? from : "");
}
