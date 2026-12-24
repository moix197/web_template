/**
 * The daily summary without a database: its email, what a failed send means,
 * and the run's own decisions. Real database: apps/base-app integration tests.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { GetAccountCommand, SESv2Client } from "@aws-sdk/client-sesv2";
import type { NotificationDigestRunState } from "@moix197/helpers/src/types/notificationDigest";

const { sendCustomEmail, verifyMailer } = vi.hoisted(() => ({ sendCustomEmail: vi.fn(), verifyMailer: vi.fn() }));
vi.mock("../mailer", () => ({ sendCustomEmail, verifyMailer }));
vi.mock("@moix197/observability/server", () => ({
    logger: { info: vi.fn(), warn: vi.fn(), debug: vi.fn(), error: vi.fn() },
}));

import { setMailConfig } from "../config";
import {
    buildNotificationDigestEmail,
    sendDailyNotificationDigest,
    type LoadDigestsParams,
    type NotificationDigest,
    type NotificationDigestDeps,
} from "../helpers/notificationDigest";
import { classifySendError, describeSendError } from "../helpers/notificationDigest/sendErrors";

const XSS = `<img src=x onerror="alert(1)">`;
const NOW = new Date("2026-12-24T09:00:00Z");
const DAY_MS = 24 * 60 * 60_000;

function makeDigest(overrides: Partial<NotificationDigest> = {}): NotificationDigest {
    return {
        to: "ana@example.com",
        userName: "Ana",
        locale: "en",
        count: 1,
        url: "https://app.example.com/dashboard/shop",
        settingsUrl: "https://app.example.com/dashboard/settings",
        unsubscribe: { page: "https://app.example.com/unsubscribe?token=t", oneClick: "https://app.example.com/api/unsubscribe?token=t" },
        workspaces: [
            {
                name: "Shop",
                url: "https://app.example.com/dashboard/shop",
                items: [{ title: "New repair", message: "A repair came in", type: "info", url: "https://app.example.com/dashboard/shop/repairs/1" }],
            },
        ],
        ...overrides,
    };
}

function makeStore(run: Partial<NotificationDigestRunState> = {}) {
    return {
        openRun: vi.fn(async () => ({ cutoff: NOW, firstCutoff: NOW, ...run })),
        advanceRun: vi.fn(async () => {}),
        finishScan: vi.fn(async () => {}),
        completeRun: vi.fn(async () => {}),
        readCovered: vi.fn(async () => new Map<string, Date>()),
        claim: vi.fn(async () => true),
        claimRetry: vi.fn(async () => true),
        markSent: vi.fn(async () => {}),
        markSkipped: vi.fn(async () => {}),
        markFailed: vi.fn(async () => {}),
        listFailed: vi.fn(async (): Promise<string[]> => []),
        hasOpen: vi.fn(async () => false),
    } satisfies NotificationDigestDeps["store"];
}

/** People u01, u02, ... served in one batch, each with one summary. */
function makeDeps(people: number, { sleep = async () => {}, ...overrides }: Partial<Omit<NotificationDigestDeps, "loadDigests">> = {}) {
    const ids = Array.from({ length: people }, (_, i) => `u${String(i + 1).padStart(2, "0")}`);
    return {
        isEnabled: () => true,
        findSetupProblem: () => undefined,
        store: makeStore(),
        listUserIds: vi.fn(async (after?: string) => ids.filter((id) => !after || id > after)),
        loadDigests: vi.fn(
            async ({ since }: LoadDigestsParams) => new Map([...since.keys()].map((id) => [id, makeDigest({ to: `${id}@example.com` })])),
        ),
        now: () => NOW,
        sleep,
        ...overrides,
    };
}

beforeEach(() => {
    vi.clearAllMocks();
    sendCustomEmail.mockResolvedValue({ messageId: "1" });
    verifyMailer.mockResolvedValue(undefined);
    setMailConfig({ appName: "Acme", accentColor: "#112233" });
});

describe("buildNotificationDigestEmail", () => {
    it.each([
        ["en", 1, "Acme: you have 1 unread notification", "Your daily summary"],
        ["en", 3, "Acme: you have 3 unread notifications", "Your daily summary"],
        ["es", 1, "Acme: tienes 1 notificación sin leer", "Tu resumen diario"],
        ["es", 3, "Acme: tienes 3 notificaciones sin leer", "Tu resumen diario"],
    ])("in %s with %i unread", (locale, count, subject, title) => {
        const email = buildNotificationDigestEmail(makeDigest({ locale, count }));
        expect(email.subject).toBe(subject);
        expect(email.html).toContain(title);
        expect(email.html).toContain(`<html lang="${locale}">`);
    });

    it("carries the brand's name and colour, and no English or dead links in another language", () => {
        const { html } = buildNotificationDigestEmail(makeDigest({ locale: "es" }));
        expect(html).toContain("#112233");
        expect(html).toContain("Abrir Acme");
        expect(html).toContain("como máximo una vez al día");
        expect(html).not.toMatch(/You're receiving|All rights reserved|\/privacy|\/support/);
    });

    it.each([
        ["en", "Unsubscribe", "Email settings"],
        ["es", "Darme de baja", "Ajustes de correo"],
    ])("has the way out in %s, and tells mail programs about it", (locale, unsubscribe, settings) => {
        const { html, headers } = buildNotificationDigestEmail(makeDigest({ locale }));
        expect(html).toMatch(new RegExp(`href="https://app.example.com/unsubscribe\\?token=t"[^>]*>${unsubscribe}<`));
        expect(html).toMatch(new RegExp(`href="https://app.example.com/dashboard/settings"[^>]*>${settings}<`));
        expect(headers).toEqual({
            "List-Unsubscribe": "<https://app.example.com/api/unsubscribe?token=t>",
            "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
        });
    });

    it("says how many more there are than it lists", () => {
        expect(buildNotificationDigestEmail(makeDigest({ count: 4 })).html).toContain("+ 3 more notifications");
        expect(buildNotificationDigestEmail(makeDigest({ count: 2 })).html).toContain("+ 1 more notification");
        expect(buildNotificationDigestEmail(makeDigest({ count: 1 })).html).not.toContain("more notification");
    });

    it("escapes everything people typed and shortens long messages", () => {
        const items = [{ title: XSS, message: `${XSS}${"a".repeat(400)}`, url: "javascript:alert(1)" }];
        const { html } = buildNotificationDigestEmail(makeDigest({ userName: XSS, workspaces: [{ name: XSS, url: "https://a.example", items }] }));
        expect(html).not.toContain("<img");
        expect(html).not.toContain("javascript:");
        expect(html).not.toContain("a".repeat(301));
    });
});

describe("classifySendError", () => {
    it.each([
        ["a refused address", { code: "EENVELOPE", responseCode: 550 }, "rejected"],
        ["a message put off by the server", { code: "EENVELOPE", responseCode: 451 }, "rejected"],
        ["a refused SES message", { name: "MessageRejected", $metadata: { httpStatusCode: 400 } }, "rejected"],
        ["no connection", { code: "ESOCKET", originalCode: "ECONNREFUSED" }, "unreachable"],
        ["no route while connecting", { code: "ESOCKET", originalCode: "EHOSTUNREACH", syscall: "connect" }, "unreachable"],
        ["a bad login", { code: "EAUTH", responseCode: 535 }, "unreachable"],
        ["a server that is closing", { code: "EPROTOCOL", responseCode: 421 }, "unreachable"],
        ["a server that turns us away", { code: "EPROTOCOL", responseCode: 554 }, "unreachable"],
        ["one address the server closes on", { code: "EENVELOPE", responseCode: 421 }, "rejected"],
        ["an expired certificate", { code: "ESOCKET", originalCode: "CERT_HAS_EXPIRED" }, "unreachable"],
        ["a certificate for another host", { code: "ESOCKET", originalCode: "ERR_TLS_CERT_ALTNAME_INVALID" }, "unreachable"],
        ["a timeout before the greeting", { code: "ETIMEDOUT", timeoutType: "GREETING_TIMEOUT" }, "unreachable"],
        ["an SES quota", { name: "TooManyRequestsException", $metadata: { httpStatusCode: 429 } }, "unreachable"],
        ["a timeout while sending", { code: "ETIMEDOUT", timeoutType: "SOCKET_TIMEOUT" }, "unknown"],
        ["a connection lost while sending", { code: "ECONNECTION", command: "CONN" }, "unknown"],
        ["a route lost while sending", { code: "ESOCKET", originalCode: "EHOSTUNREACH", syscall: "write" }, "unknown"],
        ["an SES server error", { name: "InternalFailure", $metadata: { httpStatusCode: 500 } }, "unknown"],
        ["an SES answer that did not come in time", { name: "TimeoutError", $metadata: { attempts: 1 } }, "unknown"],
        ["anything else", "boom", "unknown"],
    ])("%s", (_what, error, expected) => {
        expect(classifySendError(error)).toBe(expected);
    });
});

it("the AWS SDK's own connection timeout means nothing was sent", async () => {
    // An address that never answers (reserved for documentation, RFC 5737)
    const client = new SESv2Client({
        region: "eu-west-1",
        endpoint: "https://192.0.2.1",
        credentials: { accessKeyId: "id", secretAccessKey: "secret" },
        maxAttempts: 1,
        requestHandler: { connectionTimeout: 50 },
    });
    const error = await client.send(new GetAccountCommand({})).catch((reason: unknown) => reason);
    client.destroy();
    expect(classifySendError(error)).toBe("unreachable");
});

describe("describeSendError", () => {
    it("names the codes and never the server's text, which may hold the address", () => {
        const error = Object.assign(new Error("550 <ana@example.com> unknown"), { code: "EENVELOPE", responseCode: 550 });
        expect(describeSendError(error)).toBe("Error EENVELOPE 550");
        expect(describeSendError("ana@example.com")).toBe("unknown error");
    });
});

describe("sendDailyNotificationDigest", () => {
    it("does nothing when switched off", async () => {
        const deps = makeDeps(1, { isEnabled: () => false });
        await sendDailyNotificationDigest(deps);
        expect(deps.store.openRun).not.toHaveBeenCalled();
        expect(sendCustomEmail).not.toHaveBeenCalled();
    });

    it("claims nobody when email is not set up", async () => {
        const deps = makeDeps(1, { findSetupProblem: () => "Email is not configured" });
        await expect(sendDailyNotificationDigest(deps)).resolves.toMatchObject({ success: false, message: "Email is not configured" });
        expect(deps.store.openRun).not.toHaveBeenCalled();
    });

    it("does nothing when the day is done", async () => {
        const deps = makeDeps(1, { store: makeStore({ completedAt: NOW }) });
        await sendDailyNotificationDigest(deps);
        expect(deps.listUserIds).not.toHaveBeenCalled();
    });

    it.each([
        ["the first run ever: one day", {}, undefined, DAY_MS],
        ["nothing sent to them before: since a day before the first run", { firstCutoff: new Date(NOW.getTime() - 2 * DAY_MS) }, undefined, 3 * DAY_MS],
        ["since their last summary", {}, new Date(NOW.getTime() - 3 * DAY_MS), 3 * DAY_MS],
        ["never more than a week", {}, new Date(NOW.getTime() - 90 * DAY_MS), 7 * DAY_MS],
        ["a week too after a long time off", { firstCutoff: new Date(NOW.getTime() - 90 * DAY_MS) }, undefined, 7 * DAY_MS],
    ])("looks back: %s", async (_what, run, covered, expected) => {
        const store = makeStore(run);
        if (covered) store.readCovered.mockResolvedValue(new Map([["u01", covered]]));
        const deps = makeDeps(1, { store });
        await sendDailyNotificationDigest(deps);
        const { since } = deps.loadDigests.mock.calls[0]![0];
        expect(NOW.getTime() - since.get("u01")!.getTime()).toBe(expected);
    });

    it("sends at most ten a second", async () => {
        const sleep = vi.fn(async (_ms: number) => {});
        await sendDailyNotificationDigest(makeDeps(25, { sleep }));
        expect(sendCustomEmail).toHaveBeenCalledTimes(25);
        expect(sleep.mock.calls).toEqual([[1000], [1000], [500]]);
    });

    it("stops when its time is up, without skipping the people left", async () => {
        let time = NOW.getTime();
        const deps = makeDeps(25, { maxRunMs: 1500, now: () => new Date(time), sleep: async (ms) => void (time += ms) });
        await sendDailyNotificationDigest(deps);
        expect(sendCustomEmail).toHaveBeenCalledTimes(20);
        expect(deps.store.advanceRun).toHaveBeenLastCalledWith("2026-12-24", { lap: 0, userId: "u20" });
        expect(deps.store.finishScan).not.toHaveBeenCalled();
        expect(deps.store.completeRun).not.toHaveBeenCalled();
    });

    it("stops at midnight UTC: the people left belong to the next day's run", async () => {
        let time = new Date("2026-12-24T23:59:59Z").getTime();
        const deps = makeDeps(25, { now: () => new Date(time), sleep: async (ms) => void (time += ms) });
        await sendDailyNotificationDigest(deps);
        expect(sendCustomEmail).toHaveBeenCalledTimes(10);
        expect(deps.store.finishScan).not.toHaveBeenCalled();
        expect(deps.store.completeRun).not.toHaveBeenCalled();
    });

    it("asks the mail library not to repeat a send by itself", async () => {
        await sendDailyNotificationDigest(makeDeps(1));
        expect(sendCustomEmail).toHaveBeenCalledWith(expect.objectContaining({ sendOnce: true }));
    });

    it("sends nothing to someone another run has claimed", async () => {
        const store = makeStore();
        store.claim.mockResolvedValue(false);
        await sendDailyNotificationDigest(makeDeps(3, { store }));
        expect(sendCustomEmail).not.toHaveBeenCalled();
    });

    it("claims nobody when the mail server can't be used", async () => {
        verifyMailer.mockRejectedValue(Object.assign(new Error("login user:secret"), { code: "EAUTH" }));
        const deps = makeDeps(3);
        await expect(sendDailyNotificationDigest(deps)).rejects.toThrow("the mail server can't be used now: Error EAUTH");
        expect(deps.store.claim).not.toHaveBeenCalled();
    });

    it("stops after one group when every send breaks off", async () => {
        sendCustomEmail.mockRejectedValue(Object.assign(new Error("closed"), { code: "ECONNECTION", command: "CONN" }));
        const deps = makeDeps(25);
        await expect(sendDailyNotificationDigest(deps)).rejects.toThrow("the mail server can't be used now");
        expect(sendCustomEmail).toHaveBeenCalledTimes(10);
    });

    it("starts after the last person the day before reached, then takes the ones before", async () => {
        const deps = makeDeps(5, { store: makeStore({ startAfter: "u03" }) });
        await sendDailyNotificationDigest(deps);
        expect(sendCustomEmail.mock.calls.map(([{ to }]) => to.slice(0, 3))).toEqual(["u04", "u05", "u01", "u02", "u03"]);
        expect(deps.store.finishScan).toHaveBeenCalledOnce();
    });

    it("stops at a mail server that can't be reached and asks for a retry", async () => {
        sendCustomEmail.mockRejectedValue(Object.assign(new Error("connect"), { code: "ECONNREFUSED" }));
        const deps = makeDeps(25);
        await expect(sendDailyNotificationDigest(deps)).rejects.toThrow("the mail server can't be used now");
        expect(sendCustomEmail).toHaveBeenCalledTimes(10);
        expect(deps.store.markFailed).toHaveBeenCalledWith("u01", "2026-12-24", { countAttempt: false });
        expect(deps.store.advanceRun).not.toHaveBeenCalled();
    });

    it("never marks a send with an unclear end as failed", async () => {
        sendCustomEmail.mockRejectedValue(Object.assign(new Error("timeout"), { code: "ETIMEDOUT", timeoutType: "SOCKET_TIMEOUT" }));
        const deps = makeDeps(1);
        await expect(sendDailyNotificationDigest(deps)).rejects.toThrow("the mail server can't be used now");
        expect(deps.store.markFailed).not.toHaveBeenCalled();
        expect(deps.store.markSent).not.toHaveBeenCalled();
    });
});
