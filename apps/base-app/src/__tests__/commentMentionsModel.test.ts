import { describe, it, expect } from "vitest";
import { Types } from "mongoose";
import Comment from "../data/models/Comment.model";

// Mentioned users' emails must not be stored with the comment (PII readable by every commenter).
describe("Comment model mentions", () => {
    it("drops display.email from a mention and keeps subjectId and name", () => {
        const subjectId = new Types.ObjectId();
        const doc = new Comment({
            tenantId: new Types.ObjectId(),
            scope: "projects",
            scopeId: new Types.ObjectId(),
            body: "<p>hi</p>",
            createdBy: new Types.ObjectId(),
            mentions: [{ subjectId, display: { name: "Ana", email: "ana@example.com" } }],
        });
        const [mention] = doc.toObject().mentions ?? [];
        expect(String(mention.subjectId)).toBe(String(subjectId));
        expect(mention.display).toEqual({ name: "Ana" });
    });
});
