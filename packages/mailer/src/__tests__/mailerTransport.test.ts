import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const sendMail = vi.fn();
const close = vi.fn();
const createTransportMock = vi.fn((_options: unknown) => ({ sendMail, close }));
vi.mock("nodemailer", () => ({
    createTransport: (options: unknown) => createTransportMock(options),
}));

const sesConstructed = vi.fn();
vi.mock("@aws-sdk/client-sesv2", () => ({
    SESv2Client: class {
        constructor(options: unknown) {
            sesConstructed(options);
        }
    },
    SendEmailCommand: class {},
}));

vi.mock("@moix197/observability/server", () => ({
    logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

import { getMailConfig, setMailConfig } from "../config";
import { buildInviteEmailContent } from "../helpers/inviteEmailContent";
import {
    createTransport,
    parseSmtpUrl,
    resolveTransportKind,
} from "../transport";
import {
    getMailer,
    sendCustomEmail,
    sendVerificationEmail,
    sendWorkspaceInviteEmail,
} from "../mailer";
import { queueEmail } from "../queueAdapter";
import { buildBrandedEmail } from "../emailTemplates";

type MailConfigShape = ReturnType<typeof getMailConfig>;

const NOT_CONFIGURED = "Email is not configured: set SMTP_URL or the AWS_SES_* variables";
const INVALID_URL = "SMTP_URL must be an smtp:// or smtps:// URL";

function makeMailConfig(overrides: Partial<MailConfigShape> = {}): MailConfigShape {
    return {
        awsAccessKeyId: "",
        awsSecretAccessKey: "",
        awsRegion: "",
        emailFrom: "from@example.com",
        smtpUrl: "",
        appName: "App",
        accentColor: "#3b82f6",
        ...overrides,
    };
}

const fullSes = {
    awsAccessKeyId: "id",
    awsSecretAccessKey: "secret",
    awsRegion: "eu-west-1",
};

// The config module is a process-wide singleton whose setter never clears a
// value, so each test resets it in place.
function useMailConfig(overrides: Partial<MailConfigShape> = {}) {
    Object.assign(getMailConfig(), makeMailConfig(overrides));
}

beforeEach(() => {
    sendMail.mockReset().mockResolvedValue({ messageId: "<m1@x>", response: "250 OK" });
    close.mockReset();
    createTransportMock.mockClear();
    sesConstructed.mockClear();
    useMailConfig();
});

describe("resolveTransportKind", () => {
    it("selects SES when all three SES values are set and no SMTP_URL", () => {
        expect(resolveTransportKind(makeMailConfig(fullSes))).toBe("ses");
    });

    it("keeps SES when SMTP_URL is also set (SES wins) and logs nothing", () => {
        const spies = (["log", "info", "warn", "error", "debug"] as const).map((m) =>
            vi.spyOn(console, m).mockImplementation(() => undefined)
        );
        expect(
            resolveTransportKind(makeMailConfig({ ...fullSes, smtpUrl: "smtp://mailpit:1025" }))
        ).toBe("ses");
        spies.forEach((spy) => {
            expect(spy).not.toHaveBeenCalled();
            spy.mockRestore();
        });
    });

    it("ignores a partial SES config when SMTP_URL is set", () => {
        expect(
            resolveTransportKind(makeMailConfig({ awsRegion: "eu-west-1", smtpUrl: "smtp://mailpit:1025" }))
        ).toBe("smtp");
    });

    it("throws 'not configured' for a partial SES config without SMTP_URL", () => {
        expect(() => resolveTransportKind(makeMailConfig({ awsRegion: "eu-west-1" }))).toThrow(
            NOT_CONFIGURED
        );
    });

    it("throws 'not configured' when neither is set", () => {
        expect(() => resolveTransportKind(makeMailConfig())).toThrow(NOT_CONFIGURED);
    });
});

describe("parseSmtpUrl", () => {
    it("treats a compose service name as local (no TLS requirement)", () => {
        expect(parseSmtpUrl("smtp://mailpit:1025")).toEqual(
            expect.objectContaining({ host: "mailpit", port: 1025, secure: false, requireTLS: false })
        );
    });

    it("requires STARTTLS off-host and decodes credentials", () => {
        const options = parseSmtpUrl("smtp://u:p%40ss@smtp.mail.example.com:587");
        expect(options).toEqual(
            expect.objectContaining({
                host: "smtp.mail.example.com",
                port: 587,
                secure: false,
                requireTLS: true,
                auth: { user: "u", pass: "p@ss" },
            })
        );
    });

    it("uses implicit TLS on 465 for smtps://", () => {
        expect(parseSmtpUrl("smtps://smtp.mail.example.com")).toEqual(
            expect.objectContaining({ port: 465, secure: true })
        );
    });

    it("defaults smtp:// to 587 with mandatory STARTTLS", () => {
        expect(parseSmtpUrl("smtp://smtp.mail.example.com")).toEqual(
            expect.objectContaining({ port: 587, requireTLS: true })
        );
    });

    it.each([
        "smtp://10.0.0.5:25",
        "smtp://172.16.0.9:25",
        "smtp://192.168.1.2:25",
        "smtp://127.0.0.1:25",
        "smtp://localhost:25",
        "smtp://[::1]:25",
    ])("treats %s as local (no TLS requirement)", (url) => {
        expect(parseSmtpUrl(url)).toEqual(expect.objectContaining({ requireTLS: false }));
    });

    it.each(["smtp://172.32.0.1:25", "smtp://8.8.8.8:25"])(
        "treats public address %s as off-host (STARTTLS required)",
        (url) => {
            expect(parseSmtpUrl(url)).toEqual(expect.objectContaining({ requireTLS: true }));
        }
    );

    it("omits auth when the URL has no credentials", () => {
        expect(parseSmtpUrl("smtp://mailpit:1025").auth).toBeUndefined();
    });

    it("decodes special characters in credentials", () => {
        expect(parseSmtpUrl("smtp://us%3Ar:p%40ss%2Fw%23@smtp.mail.example.com:587").auth).toEqual({
            user: "us:r",
            pass: "p@ss/w#",
        });
    });

    it("never weakens certificate checks and sets serverless-safe timeouts", () => {
        const options = parseSmtpUrl("smtp://u:p@smtp.mail.example.com:587");
        expect(options.tls?.rejectUnauthorized).not.toBe(false);
        expect(options).toEqual(
            expect.objectContaining({
                connectionTimeout: 10_000,
                greetingTimeout: 10_000,
                socketTimeout: 20_000,
            })
        );
        expect(options).not.toHaveProperty("pool", true);
        expect(options).not.toHaveProperty("logger");
        expect(options).not.toHaveProperty("debug");
    });

    it.each(["http://x", "not a url", "smtp://", ""])("rejects %j with the generic message", (url) => {
        expect(() => parseSmtpUrl(url)).toThrow(INVALID_URL);
    });

    it.each([
        "http://u:s3cret@smtp.mail.example.com",
        "smtp://u:s3cret@",
        "smtp://u:s3cret@ bad host",
        "smtp://u:s3cret@smtp.mail.example.com:99999",
        "smtp://u:s3cret%zz@smtp.mail.example.com",
    ])("does not leak credentials for invalid %s", (url) => {
        const spies = (["log", "info", "warn", "error", "debug"] as const).map((m) =>
            vi.spyOn(console, m).mockImplementation(() => undefined)
        );
        let caught: unknown;
        try {
            parseSmtpUrl(url);
        } catch (error) {
            caught = error;
        }
        expect(caught).toBeInstanceOf(Error);
        const err = caught as Error & { cause?: unknown; input?: unknown };
        const surfaced = [err.message, String(err.stack), String(err.cause), String(err.input)].join("\n");
        for (const secret of ["s3cret", "u:s3cret", url]) {
            expect(surfaced).not.toContain(secret);
        }
        spies.forEach((spy) => {
            const logged = JSON.stringify(spy.mock.calls);
            expect(logged).not.toContain("s3cret");
            spy.mockRestore();
        });
    });
});

describe("createTransport", () => {
    it("builds an SMTP transport from the parsed URL", () => {
        createTransport(makeMailConfig({ smtpUrl: "smtp://mailpit:1025" }));
        expect(createTransportMock).toHaveBeenCalledWith(
            expect.objectContaining({ host: "mailpit", port: 1025, secure: false })
        );
        expect(sesConstructed).not.toHaveBeenCalled();
    });

    it("builds the SES client when SES is fully set (even with SMTP_URL)", () => {
        createTransport(makeMailConfig({ ...fullSes, smtpUrl: "smtp://mailpit:1025" }));
        expect(sesConstructed).toHaveBeenCalledWith(
            expect.objectContaining({
                region: "eu-west-1",
                credentials: { accessKeyId: "id", secretAccessKey: "secret" },
            })
        );
        expect(createTransportMock).toHaveBeenCalledWith(
            expect.objectContaining({ SES: expect.anything() })
        );
    });

    // Regression: the SDK makes three attempts by default, so one summary could arrive three times
    it("lets the SES client try once, with a time limit, only for a send that must not repeat", async () => {
        useMailConfig(fullSes);
        const mail = { to: "to@example.com", subject: "Hi", html: "<p>x</p>" };
        await sendCustomEmail({ ...mail, sendOnce: true });
        await sendCustomEmail(mail);
        expect(sesConstructed.mock.calls[0]![0]).toMatchObject({
            maxAttempts: 1,
            requestHandler: { connectionTimeout: 10_000, requestTimeout: 20_000, throwOnRequestTimeout: true },
        });
        expect(sesConstructed.mock.calls[1]![0]).not.toHaveProperty("maxAttempts");
    });

    it("constructs nothing when an invalid SMTP_URL throws", () => {
        expect(() => createTransport(makeMailConfig({ smtpUrl: "http://x" }))).toThrow(INVALID_URL);
        expect(createTransportMock).not.toHaveBeenCalled();
        expect(sesConstructed).not.toHaveBeenCalled();
    });

    it("creates a new transport per call (no module-level cache)", () => {
        useMailConfig({ smtpUrl: "smtp://mailpit:1025" });
        getMailer();
        getMailer();
        expect(createTransportMock).toHaveBeenCalledTimes(2);
    });
});

const senders = [
    {
        name: "sendVerificationEmail",
        send: () => sendVerificationEmail({ to: "to@example.com", magicLink: "https://app.example.com/l" }),
    },
    {
        name: "sendWorkspaceInviteEmail",
        send: () =>
            sendWorkspaceInviteEmail({
                to: "to@example.com",
                workspaceName: "Acme",
                approveUrl: "https://app.example.com/a",
            }),
    },
    {
        name: "sendCustomEmail",
        send: () => sendCustomEmail({ to: "to@example.com", subject: "Hi", html: "<p>x</p>" }),
    },
];

describe.each(senders)("$name over SMTP", ({ send }) => {
    it("delivers through the SMTP transport and closes it", async () => {
        useMailConfig({ smtpUrl: "smtp://mailpit:1025" });
        const result = await send();
        expect(createTransportMock).toHaveBeenCalledWith(expect.objectContaining({ host: "mailpit" }));
        expect(sesConstructed).not.toHaveBeenCalled();
        expect(sendMail).toHaveBeenCalledWith(
            expect.objectContaining({ to: "to@example.com", from: "from@example.com" })
        );
        expect(result).toEqual({ messageId: "<m1@x>", response: "250 OK" });
        expect(close).toHaveBeenCalledTimes(1);
    });

    it("closes the transport when sendMail rejects", async () => {
        useMailConfig({ smtpUrl: "smtp://mailpit:1025" });
        sendMail.mockRejectedValueOnce(new Error("boom"));
        await expect(send()).rejects.toThrow("boom");
        expect(close).toHaveBeenCalledTimes(1);
    });

    it("rejects with 'not configured' and constructs no transport", async () => {
        await expect(send()).rejects.toThrow(NOT_CONFIGURED);
        expect(createTransportMock).not.toHaveBeenCalled();
        expect(sesConstructed).not.toHaveBeenCalled();
        expect(sendMail).not.toHaveBeenCalled();
    });
});

describe("setMailConfig", () => {
    it("stores smtpUrl and never validates or throws at setup time", () => {
        expect(() => setMailConfig({})).not.toThrow();
        expect(() => setMailConfig({ smtpUrl: "not a url" })).not.toThrow();
        expect(getMailConfig().smtpUrl).toBe("not a url");
    });
});

describe("queueEmail sync (inline) path over SMTP", () => {
    afterEach(() => {
        useMailConfig();
    });

    it("sends a custom email through the SMTP transport", async () => {
        useMailConfig({ smtpUrl: "smtp://mailpit:1025" });
        const result = await queueEmail({
            jobType: "custom",
            to: "to@example.com",
            subject: "Queued",
            html: "<p>q</p>",
        });
        expect(result).toEqual(expect.objectContaining({ success: true, mode: "sync", messageId: "<m1@x>" }));
        expect(sendMail).toHaveBeenCalledWith(
            expect.objectContaining({ to: "to@example.com", subject: "Queued" })
        );
        expect(close).toHaveBeenCalledTimes(1);
    });
});

describe("app name", () => {
    it("emails without a name of their own use the configured one", async () => {
        vi.stubEnv("SYSTEM_TENANT_NAME", "");
        useMailConfig({ smtpUrl: "smtp://mailpit:1025" });
        setMailConfig({ appName: "Acme" });
        await sendVerificationEmail({ to: "to@example.com", magicLink: "https://app.example.com/l" });
        expect(sendMail).toHaveBeenLastCalledWith(expect.objectContaining({ subject: "Sign in to Acme" }));
        expect(buildBrandedEmail("<p>x</p>")).toContain("you're part of Acme.");
        vi.unstubAllEnvs();
    });
});

describe("accent colour", () => {
    const TENANT = { name: "Studio", language: "en" };

    it("colours the sign-in, invite and branded emails", async () => {
        useMailConfig({ smtpUrl: "smtp://mailpit:1025" });
        setMailConfig({ accentColor: "#aa0011" });
        await sendVerificationEmail({ to: "to@example.com", magicLink: "https://app.example.com/l" });
        const [mail] = sendMail.mock.lastCall as unknown as [{ html: string }];
        for (const html of [mail.html, buildInviteEmailContent(TENANT, "https://app.example.com/i").body, buildBrandedEmail("<p>x</p>")]) {
            expect(html).toContain("#aa0011");
            expect(html).not.toContain("#3b82f6");
        }
    });

    it.each(["red", "#fff", `#aa0011;background:url(//evil)`, `"><script>`])("ignores %j, which is not a 6-digit hex colour", (accentColor) => {
        useMailConfig();
        setMailConfig({ accentColor });
        expect(getMailConfig().accentColor).toBe("#3b82f6");
    });
});

describe("sendVerificationEmail lifetime", () => {
    // Regression: the mail always said 24 hours; links last 30 minutes by default.
    it.each([
        [30, "This link will expire in 30 minutes."],
        [undefined, "sign in to your account.</p>"],
    ])("with expiresInMinutes=%s", async (expiresInMinutes, expected) => {
        useMailConfig({ smtpUrl: "smtp://mailpit:1025" });
        await sendVerificationEmail({ to: "to@example.com", magicLink: "https://app.example.com/l", expiresInMinutes });
        const html = String(sendMail.mock.calls.at(-1)?.[0]?.html);
        expect(html).toContain(expected);
        expect(html).not.toContain("24 hours");
    });
});
