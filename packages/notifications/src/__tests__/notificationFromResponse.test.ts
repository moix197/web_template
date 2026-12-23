import { describe, it, expect } from "vitest";
import { notificationFromResponse } from "../utils/notificationFromResponse";

describe("notificationFromResponse", () => {
    it("reads the typed fields", () => {
        expect(
            notificationFromResponse({
                err: true,
                title: "T",
                message: "M",
                type: "warning",
                autoHideDuration: 1000,
                countdown: 3,
            })
        ).toEqual({
            err: true,
            title: "T",
            message: "M",
            type: "warning",
            autoHideDuration: 1000,
            countdown: 3,
        });
    });

    it("normalizes a truthy non-boolean err to true", () => {
        expect(notificationFromResponse({ err: "yes" })).toEqual({ err: true });
    });

    it("ignores fields with the wrong type and unknown fields", () => {
        expect(
            notificationFromResponse({
                title: 1,
                message: { a: 1 },
                type: null,
                autoHideDuration: "5",
                countdown: "2",
                data: [1],
            })
        ).toEqual({});
    });

    it("throws for a missing body instead of reporting success", () => {
        expect(() => notificationFromResponse(null)).toThrow(TypeError);
        expect(() => notificationFromResponse(undefined)).toThrow(TypeError);
    });

    it("returns an empty input for other non-object bodies", () => {
        expect(notificationFromResponse("oops")).toEqual({});
    });
});
