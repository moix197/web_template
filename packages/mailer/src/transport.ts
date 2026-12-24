import * as nodemailer from "nodemailer";
import type SMTPTransport from "nodemailer/lib/smtp-transport";
import { SESv2Client, SendEmailCommand } from "@aws-sdk/client-sesv2";
import type { MailConfig } from "./config";

type TransportKind = "ses" | "smtp";
// The part of a nodemailer transporter the senders use; SES and SMTP transporters
// have different generic types but both satisfy it.
interface MailTransporter {
    sendMail(message: nodemailer.SendMailOptions): Promise<{ messageId: string; response: string }>;
    verify(): Promise<unknown>;
    close(): void;
}

interface TransportOptions {
    /** Never hand the same message over twice: the SES client repeats a request whose answer got lost. */
    sendOnce?: boolean;
}

/** One attempt, and no waiting forever for an answer (the SDK has no time limit of its own). */
const SES_SEND_ONCE = {
    maxAttempts: 1,
    requestHandler: { connectionTimeout: 10_000, requestTimeout: 20_000, throwOnRequestTimeout: true },
};

// @types/nodemailer only models the SES v1 transport options, so the SESv2
// shape (`sesClient` + `SendEmailCommand`) is declared here.
interface SesV2TransportOptions extends nodemailer.TransportOptions {
    SES: { sesClient: SESv2Client; SendEmailCommand: typeof SendEmailCommand };
}

const NOT_CONFIGURED_MESSAGE = "Email is not configured: set SMTP_URL or the AWS_SES_* variables";
// Never include the URL: it carries the SMTP credentials.
const INVALID_SMTP_URL_MESSAGE = "SMTP_URL must be an smtp:// or smtps:// URL";

function hasFullSesConfig({ awsAccessKeyId, awsSecretAccessKey, awsRegion }: MailConfig): boolean {
    return Boolean(awsAccessKeyId && awsSecretAccessKey && awsRegion);
}

/** SES when all three SES values are set (back-compat), else SMTP, else throws. */
function resolveTransportKind(config: MailConfig): TransportKind {
    if (hasFullSesConfig(config)) return "ses";
    if (config.smtpUrl) return "smtp";
    throw new Error(NOT_CONFIGURED_MESSAGE);
}

function isPrivateIPv4(host: string): boolean {
    const match = /^(\d{1,3})\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/.exec(host);
    if (!match) return false;
    const [a, b] = [Number(match[1]), Number(match[2])];
    return a === 10 || a === 127 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}

/** Local = loopback, RFC1918, or a single-label name such as a compose service (`mailpit`). */
function isLocalSmtpHost(hostname: string): boolean {
    const host = hostname.replace(/^\[|\]$/g, "").toLowerCase();
    if (host === "localhost" || host === "::1") return true;
    if (isPrivateIPv4(host)) return true;
    return !host.includes(".") && !host.includes(":");
}

function parseUrlOrThrow(smtpUrl: string): URL {
    let url: URL;
    try {
        url = new URL(smtpUrl);
    } catch {
        throw new Error(INVALID_SMTP_URL_MESSAGE);
    }
    if ((url.protocol !== "smtp:" && url.protocol !== "smtps:") || !url.hostname) {
        throw new Error(INVALID_SMTP_URL_MESSAGE);
    }
    return url;
}

function decodeAuth(url: URL): SMTPTransport.Options["auth"] {
    if (!url.username && !url.password) return undefined;
    try {
        return { user: decodeURIComponent(url.username), pass: decodeURIComponent(url.password) };
    } catch {
        throw new Error(INVALID_SMTP_URL_MESSAGE);
    }
}

/** Parses `smtp://` / `smtps://` into nodemailer options; STARTTLS is mandatory off-host. */
function parseSmtpUrl(smtpUrl: string): SMTPTransport.Options {
    const url = parseUrlOrThrow(smtpUrl);
    const secure = url.protocol === "smtps:";
    const auth = decodeAuth(url);
    return {
        host: url.hostname.replace(/^\[|\]$/g, ""),
        port: url.port ? Number(url.port) : secure ? 465 : 587,
        secure,
        requireTLS: !secure && !isLocalSmtpHost(url.hostname),
        connectionTimeout: 10_000,
        greetingTimeout: 10_000,
        socketTimeout: 20_000,
        ...(auth ? { auth } : {}),
    };
}

function createSesTransport(
    { awsAccessKeyId, awsSecretAccessKey, awsRegion }: MailConfig,
    { sendOnce }: TransportOptions,
): MailTransporter {
    const sesClient = new SESv2Client({
        region: awsRegion,
        credentials: { accessKeyId: awsAccessKeyId, secretAccessKey: awsSecretAccessKey },
        ...(sendOnce ? SES_SEND_ONCE : {}),
    });
    const transportOptions: SesV2TransportOptions = { SES: { sesClient, SendEmailCommand } };
    return nodemailer.createTransport(transportOptions);
}

/** Builds a fresh transport per call (never cached: safe across serverless freezes). */
function createTransport(config: MailConfig, options: TransportOptions = {}): MailTransporter {
    if (resolveTransportKind(config) === "ses") return createSesTransport(config, options);
    return nodemailer.createTransport(parseSmtpUrl(config.smtpUrl));
}

export { resolveTransportKind, parseSmtpUrl, createTransport };
export type { TransportKind, TransportOptions, MailTransporter };
