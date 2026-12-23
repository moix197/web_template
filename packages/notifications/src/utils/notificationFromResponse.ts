import { isRecord } from "@moix197/helpers/src/configHelpers/readFormFields";
import type { NotificationInput } from "../providers/NotificationContextProvider";

// Builds a NotificationInput from an untyped API response body. Reads only the
// JSON-able fields and type-checks each. Throws on null/undefined so a missing
// response is never shown as a success; any other non-object yields an empty input.
export function notificationFromResponse(body: unknown): NotificationInput {
    if (body == null) throw new TypeError("Empty API response");
    if (!isRecord(body)) return {};
    const input: NotificationInput = {};
    if (body.err) input.err = true;
    if (typeof body.title === "string") input.title = body.title;
    if (typeof body.message === "string") input.message = body.message;
    if (typeof body.type === "string") input.type = body.type;
    if (typeof body.autoHideDuration === "number") {
        input.autoHideDuration = body.autoHideDuration;
    }
    if (typeof body.countdown === "number") input.countdown = body.countdown;
    return input;
}
