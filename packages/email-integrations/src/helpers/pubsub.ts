export interface PubSubMessage {
    emailAddress: string;
    historyId: string;
}

export function decodePubSubPayload(data: string): PubSubMessage {
    const decoded = Buffer.from(data, "base64").toString("utf-8");
    return JSON.parse(decoded) as PubSubMessage;
}
