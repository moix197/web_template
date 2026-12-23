import { describe, it, expect, vi, beforeEach } from "vitest";
import { notifyDisconnected } from "../providers/gmail/notifyDisconnected";

function makeDeps(overrides: {
    owners?: Array<{ _id: { toString(): string } }>;
    sendEmailsImpl?: () => Promise<unknown>;
} = {}) {
    const owners = overrides.owners ?? [{ _id: { toString: () => "ut1" } }];
    return {
        getDataFromDb: vi.fn().mockResolvedValue(owners),
        sendEmails:
            overrides.sendEmailsImpl != null
                ? vi.fn().mockImplementation(overrides.sendEmailsImpl)
                : vi.fn().mockResolvedValue(undefined),
        models: {},
    };
}

describe("notifyDisconnected", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it("sends email to owner when owner is found", async () => {
        const deps = makeDeps({ owners: [{ _id: { toString: () => "owner1" } }] });

        await notifyDisconnected("tenant1", "test@gmail.com", deps);

        expect(deps.getDataFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                category: "userTenants",
                data: expect.objectContaining({ tenantId: "tenant1", role: "owner" }),
            })
        );
        expect(deps.sendEmails).toHaveBeenCalledWith(
            expect.objectContaining({
                recipients: ["owner1"],
                subject: expect.stringContaining("disconnected"),
                body: expect.stringContaining("test@gmail.com"),
            })
        );
    });

    it("HTML-escapes the account address in the body", async () => {
        const deps = makeDeps();

        await notifyDisconnected("tenant1", `<script>x</script>"a"&b@gmail.com`, deps);

        const { body } = deps.sendEmails.mock.calls[0]![0];
        expect(body).toContain("&lt;script&gt;x&lt;/script&gt;&quot;a&quot;&amp;b@gmail.com");
        expect(body).not.toContain("<script>");
    });

    it("does not send email when no owner exists", async () => {
        const deps = makeDeps({ owners: [] });

        await notifyDisconnected("tenant1", "test@gmail.com", deps);

        expect(deps.sendEmails).not.toHaveBeenCalled();
    });

    it("does not propagate when sendEmails throws", async () => {
        const deps = makeDeps({
            sendEmailsImpl: async () => {
                throw new Error("SMTP failure");
            },
        });

        // Should not throw
        await expect(
            notifyDisconnected("tenant1", "test@gmail.com", deps)
        ).resolves.toBeUndefined();
    });

    it("does not propagate when getDataFromDb throws", async () => {
        const deps = {
            getDataFromDb: vi.fn().mockRejectedValue(new Error("DB error")),
            sendEmails: vi.fn(),
            models: {},
        };

        await expect(
            notifyDisconnected("tenant1", "fail@gmail.com", deps)
        ).resolves.toBeUndefined();

        expect(deps.sendEmails).not.toHaveBeenCalled();
    });

    it("uses first owner when multiple owners returned", async () => {
        const deps = makeDeps({
            owners: [
                { _id: { toString: () => "first_owner" } },
                { _id: { toString: () => "second_owner" } },
            ],
        });

        await notifyDisconnected("tenant1", "test@gmail.com", deps);

        expect(deps.sendEmails).toHaveBeenCalledWith(
            expect.objectContaining({ recipients: ["first_owner"] })
        );
    });
});
