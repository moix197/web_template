export interface PubSubMessage {
    emailAddress: string;
    historyId: string;
}

export function decodePubSubPayload(data: string): PubSubMessage {
    const decoded = Buffer.from(data, "base64").toString("utf-8");
    // Unchecked: only the JSON syntax is verified. The push is OIDC-verified as
    // sent by Google; a payload without these string fields passes through as-is.
    return JSON.parse(decoded) as PubSubMessage;
}
