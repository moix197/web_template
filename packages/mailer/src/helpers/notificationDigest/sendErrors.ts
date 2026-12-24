/**
 * What a failed send means for sending the same mail again:
 * - `rejected`: the server refused this message, so it did not go out;
 * - `unreachable`: no message can go out now (no connection, bad login, quota);
 * - `unknown`: the connection broke while sending, so it may have gone out.
 */
export type SendFailure = "rejected" | "unreachable" | "unknown";

/** The fields nodemailer (SMTP) and the AWS SDK (SES) put on their errors. */
interface SendErrorFields {
    name?: string;
    message?: string;
    code?: string;
    originalCode?: string;
    /** Set by Node on socket errors: `connect` means nothing was sent yet. */
    syscall?: string;
    responseCode?: number;
    timeoutType?: string;
    $metadata?: { httpStatusCode?: number };
}

const NOT_CONNECTED_CODES = new Set(["ECONNREFUSED", "ENOTFOUND", "EAI_AGAIN", "EDNS", "ETLS"]);
const NOT_ALLOWED_CODES = new Set(["EAUTH", "ENOAUTH", "EOAUTH2", "ECONFIG"]);
/** Timeouts before the server could have been given a message. */
const EARLY_TIMEOUTS = new Set(["CONNECT_TIMEOUT", "GREETING_TIMEOUT", "UPGRADE_TIMEOUT"]);
/** The AWS SDK's connection timeout has no code of its own, unlike its timeout for the answer. */
const SES_NOT_CONNECTED = "did not establish a connection";
const REFUSED_MESSAGE_CODES = new Set(["EENVELOPE", "EMESSAGE"]);
const SES_ACCOUNT_ERRORS = new Set([
    "AccountSuspendedException",
    "SendingPausedException",
    "MailFromDomainNotVerifiedException",
    "LimitExceededException",
    "TooManyRequestsException",
]);
/** Node's codes for a certificate that is expired, unknown or for another host. */
const BAD_CERTIFICATE = /^(CERT_|DEPTH_ZERO_|SELF_SIGNED_|UNABLE_TO_|ERR_TLS_CERT_)/;

function classifySesError({ name = "", $metadata }: SendErrorFields): SendFailure {
    const status = $metadata?.httpStatusCode ?? 0;
    if (SES_ACCOUNT_ERRORS.has(name) || status === 401 || status === 403 || status === 429) return "unreachable";
    return status >= 400 && status < 500 ? "rejected" : "unknown";
}

function neverConnected({ name, message = "", code = "", originalCode = "", timeoutType = "", syscall }: SendErrorFields): boolean {
    return (
        syscall === "connect" ||
        NOT_CONNECTED_CODES.has(code) ||
        NOT_CONNECTED_CODES.has(originalCode) ||
        BAD_CERTIFICATE.test(originalCode || code) ||
        NOT_ALLOWED_CODES.has(code) ||
        EARLY_TIMEOUTS.has(timeoutType) ||
        (name === "TimeoutError" && message.includes(SES_NOT_CONNECTED))
    );
}

export function classifySendError(error: unknown): SendFailure {
    if (typeof error !== "object" || error === null) return "unknown";
    const fields: SendErrorFields = error;
    if (neverConnected(fields)) return "unreachable";
    // Refused at the sender, the address or the text: also a 421, which some servers give for one address only
    if (REFUSED_MESSAGE_CODES.has(fields.code ?? "")) return "rejected";
    // Refused before that, e.g. at the greeting
    if ((fields.responseCode ?? 0) >= 400) return "unreachable";
    return fields.$metadata ? classifySesError(fields) : "unknown";
}

/** The error for logs and job history: codes only, since server replies often quote the address. */
export function describeSendError(error: unknown): string {
    if (typeof error !== "object" || error === null) return "unknown error";
    const { name, code, originalCode, responseCode, $metadata }: SendErrorFields = error;
    return [name, code, originalCode, responseCode, $metadata?.httpStatusCode].filter(Boolean).join(" ") || "unknown error";
}
