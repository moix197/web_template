import { describe, it, expect } from "vitest";
import { UserFacingError } from "../api/handlers/UserFacingError";

describe("UserFacingError — object-variant (key) constructor", () => {
    it("stores translationKey from the options object", () => {
        const err = new UserFacingError({ key: "errors.itemIdRequired" });
        expect(err.translationKey).toBe("errors.itemIdRequired");
    });

    it("stores translationArgs when provided", () => {
        const args = { field: "email" };
        const err = new UserFacingError({ key: "errors.validationError", args });
        expect(err.translationArgs).toEqual(args);
    });

    it("sets translationArgs to undefined when not provided", () => {
        const err = new UserFacingError({ key: "errors.itemIdRequired" });
        expect(err.translationArgs).toBeUndefined();
    });

    it("defaults statusCode to 400 when not provided", () => {
        const err = new UserFacingError({ key: "errors.itemIdRequired" });
        expect(err.statusCode).toBe(400);
    });

    it("uses the provided statusCode", () => {
        const err = new UserFacingError({ key: "errors.unexpectedError", statusCode: 500 });
        expect(err.statusCode).toBe(500);
    });

    it("sets message to empty string (message is populated at serialisation time)", () => {
        const err = new UserFacingError({ key: "errors.itemIdRequired" });
        expect(err.message).toBe("");
    });

    it("has name 'UserFacingError'", () => {
        const err = new UserFacingError({ key: "errors.itemIdRequired" });
        expect(err.name).toBe("UserFacingError");
    });

    it("is instanceof Error and instanceof UserFacingError", () => {
        const err = new UserFacingError({ key: "errors.itemIdRequired" });
        expect(err).toBeInstanceOf(Error);
        expect(err).toBeInstanceOf(UserFacingError);
    });
});

describe("UserFacingError — legacy string constructor", () => {
    it("stores the message string", () => {
        const err = new UserFacingError("Please provide a valid email");
        expect(err.message).toBe("Please provide a valid email");
    });

    it("leaves translationKey undefined", () => {
        const err = new UserFacingError("Some error");
        expect(err.translationKey).toBeUndefined();
    });

    it("defaults statusCode to 400 when not provided", () => {
        const err = new UserFacingError("Some error");
        expect(err.statusCode).toBe(400);
    });

    it("uses the provided statusCode", () => {
        const err = new UserFacingError("Not found", 404);
        expect(err.statusCode).toBe(404);
    });

    it("has name 'UserFacingError'", () => {
        const err = new UserFacingError("Some error");
        expect(err.name).toBe("UserFacingError");
    });

    it("is instanceof Error and instanceof UserFacingError", () => {
        const err = new UserFacingError("Some error");
        expect(err).toBeInstanceOf(Error);
        expect(err).toBeInstanceOf(UserFacingError);
    });
});
