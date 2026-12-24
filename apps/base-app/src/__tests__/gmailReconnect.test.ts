import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ getDataFromDb: vi.fn(), updateItemFromDb: vi.fn(), addItemToDb: vi.fn() }));

vi.mock("@moix197/db/server", () => m);
vi.mock("@/data/models/models", () => ({ basicModels: {} }));
vi.mock("@moix197/helpers/src/secureBroadcast", () => ({ secureBroadcast: vi.fn(async () => undefined) }));
vi.mock("@moix197/email-integrations/server", () => ({ registerWatch: vi.fn() }));

import { activateGmailIntegration } from "@/lib/gmailIntegrationActivation";

const TENANT = "64b000000000000000000001";
const ROW = "64b0000000000000000000e1";

beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("GMAIL_PUBSUB_TOPIC", "");
});

describe("activateGmailIntegration on an existing row", () => {
    // `data` is flattened to `credentials.accessToken`..., which merges with the stored
    // credentials and is refused when those can't be decrypted: reconnecting is the way out.
    it("replaces the stored credentials as a whole, inside the workspace", async () => {
        m.getDataFromDb.mockResolvedValue([{ _id: ROW }]);
        const tokens = { accessToken: "at", refreshToken: "rt", tokenExpiry: 0 };

        await activateGmailIntegration({ tenantId: TENANT, email: "a@example.com", tokens });

        expect(m.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                id: ROW,
                filterValues: { tenantId: TENANT },
                customUpdateField: { $set: expect.objectContaining({ status: "connected", syncStatus: "ok", credentials: tokens }) },
            }),
        );
        expect(m.addItemToDb).not.toHaveBeenCalled();
    });
});
