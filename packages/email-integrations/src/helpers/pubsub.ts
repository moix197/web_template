import { readProperty } from "@moix197/helpers";

export interface PubSubMessage {
    emailAddress: string;
    historyId: string;
}

export function decodePubSubPayload(data: string): PubSubMessage {
    const decoded = Buffer.from(data, "base64").toString("utf-8");
    const payload: unknown = JSON.parse(decoded);
    // The address becomes a query filter, so an object here could match every mailbox.
    const emailAddress = readProperty(payload, "emailAddress");
    if (typeof emailAddress !== "string" || !emailAddress) {
        throw new Error("Pub/Sub payload has no emailAddress");
    }
    // Unchecked: historyId is passed through as sent (Gmail may send a number).
    return payload as PubSubMessage;
}
