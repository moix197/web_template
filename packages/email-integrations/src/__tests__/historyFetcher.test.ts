import { describe, it, expect, vi, beforeEach } from "vitest";
import { fetchHistorySince } from "../providers/gmail/historyFetcher";

// --- Module mocks ---

vi.mock("../providers/gmail/client", () => ({
    buildGmailOAuth2Client: vi.fn().mockReturnValue({ setCredentials: vi.fn() }),
}));

vi.mock("../providers/gmail/watchManager", () => ({
    registerWatch: vi.fn(),
}));

const mockHistoryList = vi.fn();
vi.mock("googleapis", () => ({
    google: {
        gmail: vi.fn(() => ({
            users: {
                history: {
                    list: mockHistoryList,
                },
            },
        })),
    },
}));

import { registerWatch } from "../providers/gmail/watchManager";

// --- Fixtures ---

const tokens = {
    accessToken: "access",
    refreshToken: "refresh",
    tokenExpiry: Date.now() + 3600_000,
};

function makeHistoryRecord(messageId: string, labelIds: string[]) {
    return {
        messagesAdded: [
            {
                message: { id: messageId, labelIds },
            },
        ],
    };
}

describe("fetchHistorySince", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it("returns messageIds from a single page", async () => {
        mockHistoryList.mockResolvedValueOnce({
            data: {
                history: [makeHistoryRecord("msg1", ["INBOX"])],
                nextPageToken: undefined,
            },
        });

        const result = await fetchHistorySince(tokens, "100");

        expect(result.messageIds).toEqual(["msg1"]);
        expect(result.watchUpdate).toBeUndefined();
        expect(mockHistoryList).toHaveBeenCalledTimes(1);
    });

    it("paginates across multiple pages", async () => {
        mockHistoryList
            .mockResolvedValueOnce({
                data: {
                    history: [makeHistoryRecord("msg1", ["INBOX"])],
                    nextPageToken: "page2",
                },
            })
            .mockResolvedValueOnce({
                data: {
                    history: [makeHistoryRecord("msg2", ["INBOX"])],
                    nextPageToken: undefined,
                },
            });

        const result = await fetchHistorySince(tokens, "100");

        expect(result.messageIds).toEqual(["msg1", "msg2"]);
        expect(mockHistoryList).toHaveBeenCalledTimes(2);
        const secondCall = mockHistoryList.mock.calls[1]![0];
        expect(secondCall.pageToken).toBe("page2");
    });

    it("returns empty messageIds when history is empty", async () => {
        mockHistoryList.mockResolvedValueOnce({
            data: { history: [], nextPageToken: undefined },
        });

        const result = await fetchHistorySince(tokens, "100");

        expect(result.messageIds).toEqual([]);
    });

    it("filters out SENT messages", async () => {
        mockHistoryList.mockResolvedValueOnce({
            data: {
                history: [
                    makeHistoryRecord("inbound1", ["INBOX"]),
                    makeHistoryRecord("sent1", ["SENT"]),
                    makeHistoryRecord("draft1", ["DRAFT"]),
                ],
                nextPageToken: undefined,
            },
        });

        const result = await fetchHistorySince(tokens, "100");

        expect(result.messageIds).toEqual(["inbound1"]);
    });

    it("filters out messages without INBOX label", async () => {
        mockHistoryList.mockResolvedValueOnce({
            data: {
                history: [
                    makeHistoryRecord("no_inbox", ["CATEGORY_PERSONAL"]),
                    makeHistoryRecord("with_inbox", ["INBOX", "UNREAD"]),
                ],
                nextPageToken: undefined,
            },
        });

        const result = await fetchHistorySince(tokens, "100");

        expect(result.messageIds).toEqual(["with_inbox"]);
    });

    it("on 404 → calls registerWatch and returns needsResync", async () => {
        const watchResult = {
            historyId: "new_history",
            watchExpiry: new Date(Date.now() + 7 * 86400_000),
        };
        mockHistoryList.mockRejectedValueOnce({ response: { status: 404 } });
        vi.mocked(registerWatch).mockResolvedValueOnce(watchResult);

        const result = await fetchHistorySince(tokens, "old_id");

        expect(result.messageIds).toEqual([]);
        expect(result.watchUpdate).toBeDefined();
        expect(result.watchUpdate!.syncStatus).toBe("needsResync");
        expect(result.watchUpdate!.historyId).toBe("new_history");
        expect(result.watchUpdate!.watchExpiry).toEqual(watchResult.watchExpiry);
        expect(registerWatch).toHaveBeenCalledTimes(1);
    });

    it("on 404 and registerWatch fails → returns syncError", async () => {
        mockHistoryList.mockRejectedValueOnce({ response: { status: 404 } });
        vi.mocked(registerWatch).mockRejectedValueOnce(new Error("Watch failed"));

        const result = await fetchHistorySince(tokens, "old_id");

        expect(result.messageIds).toEqual([]);
        expect(result.watchUpdate!.syncStatus).toBe("syncError");
        expect(result.watchUpdate!.historyId).toBe("old_id");
        expect(result.watchUpdate!.watchExpiry).toEqual(new Date(0));
    });

    it("rethrows non-404 errors", async () => {
        mockHistoryList.mockRejectedValueOnce({ response: { status: 500 }, message: "Server Error" });

        await expect(fetchHistorySince(tokens, "100")).rejects.toMatchObject({
            response: { status: 500 },
        });
    });

    it("passes startHistoryId and historyTypes on first call", async () => {
        mockHistoryList.mockResolvedValueOnce({
            data: { history: [], nextPageToken: undefined },
        });

        await fetchHistorySince(tokens, "start_id");

        expect(mockHistoryList).toHaveBeenCalledWith(
            expect.objectContaining({
                userId: "me",
                startHistoryId: "start_id",
                historyTypes: ["messageAdded"],
            })
        );
    });
});
