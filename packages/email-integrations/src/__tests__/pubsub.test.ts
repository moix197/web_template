import { describe, it, expect } from "vitest";
import { decodePubSubPayload } from "../helpers/pubsub";

const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64");

describe("decodePubSubPayload", () => {
    it("decodes a Gmail push payload", () => {
        expect(decodePubSubPayload(encode({ emailAddress: "a@acme.test", historyId: "42" }))).toEqual({
            emailAddress: "a@acme.test",
            historyId: "42",
        });
    });

    it("keeps a numeric historyId as sent", () => {
        expect(decodePubSubPayload(encode({ emailAddress: "a@acme.test", historyId: 42 })).historyId).toBe(42);
    });

    // The address becomes a query filter: an operator object would match every mailbox.
    it.each([{ emailAddress: { $ne: null }, historyId: "1" }, { emailAddress: "" }, { historyId: "1" }, null])(
        "rejects a payload without a text email address: %j",
        (payload) => {
            expect(() => decodePubSubPayload(encode(payload))).toThrow("emailAddress");
        },
    );
});
