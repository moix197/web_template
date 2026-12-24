import { describe, it, expect } from "vitest";
import { Types } from "mongoose";
import Comment from "../data/models/Comment.model";

// Mentioned users' emails must not be stored with the comment (PII readable by every commenter).
describe("Comment model mentions", () => {
    it("drops mention and author emails, keeping ids and names", () => {
        const subjectId = new Types.ObjectId();
        const doc = new Comment({
            tenantId: new Types.ObjectId(),
            scope: "projects",
            scopeId: new Types.ObjectId(),
            body: "<p>hi</p>",
            createdBy: new Types.ObjectId(),
            createdByDisplay: { name: "Bo", email: "bo@example.com" },
            mentions: [{ subjectId, display: { name: "Ana", email: "ana@example.com" } }],
        });
        expect(doc.toObject().createdByDisplay).toEqual({ name: "Bo" });
        const [mention] = doc.toObject().mentions ?? [];
        expect(String(mention!.subjectId)).toBe(String(subjectId));
        expect(mention!.display).toEqual({ name: "Ana" });
    });
});
