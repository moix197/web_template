import { describe, it, expect, vi, beforeEach } from "vitest";
import { refreshAccessToken } from "../providers/gmail/oauth";

// Mock the client builder so no real OAuth2Client or config is needed.
// Untyped on purpose: it returns a partial OAuth2Client fake.
const mockBuildGmailOAuth2Client = vi.hoisted(() => vi.fn());
vi.mock("../providers/gmail/client", () => ({
    buildGmailOAuth2Client: mockBuildGmailOAuth2Client,
}));

function makeMockOAuth2Client(overrides: {
    refreshAccessToken?: () => Promise<unknown>;
} = {}) {
    return {
        setCredentials: vi.fn(),
        refreshAccessToken:
            overrides.refreshAccessToken ??
            vi.fn().mockResolvedValue({
                credentials: {
                    access_token: "new_access",
                    refresh_token: "new_refresh",
                    expiry_date: Date.now() + 3600 * 1000,
                },
            }),
    };
}

describe("refreshAccessToken", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it("returns ok:true with new tokens on success", async () => {
        const expiry = Date.now() + 3600 * 1000;
        const mockClient = makeMockOAuth2Client({
            refreshAccessToken: vi.fn().mockResolvedValue({
                credentials: {
                    access_token: "new_access_token",
                    refresh_token: "new_refresh_token",
                    expiry_date: expiry,
                },
            }),
        });
        mockBuildGmailOAuth2Client.mockReturnValue(mockClient);

        const result = await refreshAccessToken("old_refresh");

        expect(result.ok).toBe(true);
        if (result.ok) {
            expect(result.tokens.accessToken).toBe("new_access_token");
            expect(result.tokens.refreshToken).toBe("new_refresh_token");
            expect(result.tokens.tokenExpiry).toBe(expiry);
        }
        expect(mockClient.setCredentials).toHaveBeenCalledWith({
            refresh_token: "old_refresh",
        });
    });

    it("falls back to original refreshToken when new one is not returned", async () => {
        const mockClient = makeMockOAuth2Client({
            refreshAccessToken: vi.fn().mockResolvedValue({
                credentials: {
                    access_token: "new_access",
                    refresh_token: null,
                    expiry_date: Date.now() + 3600 * 1000,
                },
            }),
        });
        mockBuildGmailOAuth2Client.mockReturnValue(mockClient);

        const result = await refreshAccessToken("original_refresh");

        expect(result.ok).toBe(true);
        if (result.ok) {
            expect(result.tokens.refreshToken).toBe("original_refresh");
        }
    });

    it("returns ok:false permanent:true for invalid_grant", async () => {
        const mockClient = makeMockOAuth2Client({
            refreshAccessToken: vi.fn().mockRejectedValue({
                response: { data: { error: "invalid_grant" } },
                message: "Token has been expired or revoked.",
            }),
        });
        mockBuildGmailOAuth2Client.mockReturnValue(mockClient);

        const result = await refreshAccessToken("bad_refresh");

        expect(result.ok).toBe(false);
        if (!result.ok) {
            expect(result.permanent).toBe(true);
            expect(result.error).toContain("invalid_grant");
        }
    });

    it("returns ok:false permanent:true for invalid_client", async () => {
        const mockClient = makeMockOAuth2Client({
            refreshAccessToken: vi.fn().mockRejectedValue({
                response: { data: { error: "invalid_client" } },
                message: "Invalid client",
            }),
        });
        mockBuildGmailOAuth2Client.mockReturnValue(mockClient);

        const result = await refreshAccessToken("r");

        expect(result.ok).toBe(false);
        if (!result.ok) {
            expect(result.permanent).toBe(true);
        }
    });

    it("returns ok:false permanent:false for network error (503)", async () => {
        const mockClient = makeMockOAuth2Client({
            refreshAccessToken: vi.fn().mockRejectedValue({
                response: { status: 503, data: { error: "service_unavailable" } },
                message: "Service Unavailable",
            }),
        });
        mockBuildGmailOAuth2Client.mockReturnValue(mockClient);

        const result = await refreshAccessToken("r");

        expect(result.ok).toBe(false);
        if (!result.ok) {
            expect(result.permanent).toBe(false);
        }
    });

    it("returns ok:false permanent:false for generic network error", async () => {
        const mockClient = makeMockOAuth2Client({
            refreshAccessToken: vi.fn().mockRejectedValue(new Error("ECONNREFUSED")),
        });
        mockBuildGmailOAuth2Client.mockReturnValue(mockClient);

        const result = await refreshAccessToken("r");

        expect(result.ok).toBe(false);
        if (!result.ok) {
            expect(result.permanent).toBe(false);
            expect(result.error).toContain("ECONNREFUSED");
        }
    });

    it("returns ok:false when no access_token in response", async () => {
        const mockClient = makeMockOAuth2Client({
            refreshAccessToken: vi.fn().mockResolvedValue({
                credentials: { access_token: null, refresh_token: "r", expiry_date: 0 },
            }),
        });
        mockBuildGmailOAuth2Client.mockReturnValue(mockClient);

        const result = await refreshAccessToken("r");

        expect(result.ok).toBe(false);
        if (!result.ok) {
            expect(result.permanent).toBe(false);
        }
    });
});
