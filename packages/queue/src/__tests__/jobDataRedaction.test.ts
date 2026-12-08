import { describe, it, expect } from "vitest";
import { JOB_SECRET_FIELDS, redactJobHistoryRecord, sanitizeJobData } from "../jobDataRedaction";

const EMAIL_JOB = {
    jobType: "workspaceInvite",
    tenantId: "64b0000000000000000000a1",
    to: "user@example.com",
    magicLink: "https://app/verify?token=SECRET_MARKER",
    approveUrl: "https://app/invite?code=SECRET_MARKER",
    html: "<p>SECRET_MARKER</p>",
    nested: { to: "other@example.com", token: "SECRET_MARKER" },
};

describe("job data redaction", () => {
    it("covers the email job secret fields", () => {
        expect(JOB_SECRET_FIELDS).toEqual(expect.arrayContaining(["to", "magicLink", "approveUrl", "html"]));
    });

    it("strips recipients, links, bodies and PII at any depth and keeps the rest", () => {
        const out = sanitizeJobData(EMAIL_JOB);
        expect(JSON.stringify(out)).not.toMatch(/SECRET_MARKER|example\.com/);
        expect(out).toEqual(expect.objectContaining({ jobType: "workspaceInvite", tenantId: EMAIL_JOB.tenantId }));
    });

    it("re-redacts stored history records (legacy rows written before the list existed)", () => {
        const record = { _id: "r1", status: "completed", jobData: EMAIL_JOB, returnValue: { to: "user@example.com" } };
        const out = redactJobHistoryRecord(record);
        expect(JSON.stringify(out)).not.toMatch(/SECRET_MARKER|example\.com/);
        expect(out).toEqual(expect.objectContaining({ _id: "r1", status: "completed" }));
    });
});
