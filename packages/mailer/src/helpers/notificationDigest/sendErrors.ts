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
const REFUSED_MESSAGE_CODES = new Set(["EENVELOPE", "EMESSAGE"]);
const SES_ACCOUNT_ERRORS = new Set([
    "AccountSuspendedException",
    "SendingPausedException",
    "MailFromDomainNotVerifiedException",
    "LimitExceededException",
    "TooManyRequestsException",
]);
/** SMTP 421: the server is closing the connection to everyone, not judging this message. */
const SMTP_SERVICE_NOT_AVAILABLE = 421;

function classifySesError({ name = "", $metadata }: SendErrorFields): SendFailure {
    const status = $metadata?.httpStatusCode ?? 0;
    if (SES_ACCOUNT_ERRORS.has(name) || status === 401 || status === 403 || status === 429) return "unreachable";
    return status >= 400 && status < 500 ? "rejected" : "unknown";
}

function neverConnected({ code = "", originalCode = "", timeoutType = "", syscall }: SendErrorFields): boolean {
    return (
        syscall === "connect" ||
        NOT_CONNECTED_CODES.has(code) ||
        NOT_CONNECTED_CODES.has(originalCode) ||
        NOT_ALLOWED_CODES.has(code) ||
        EARLY_TIMEOUTS.has(timeoutType)
    );
}

export function classifySendError(error: unknown): SendFailure {
    if (typeof error !== "object" || error === null) return "unknown";
    const fields: SendErrorFields = error;
    if (neverConnected(fields) || fields.responseCode === SMTP_SERVICE_NOT_AVAILABLE) return "unreachable";
    if ((fields.responseCode ?? 0) >= 400 || REFUSED_MESSAGE_CODES.has(fields.code ?? "")) return "rejected";
    return fields.$metadata ? classifySesError(fields) : "unknown";
}
