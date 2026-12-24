// Import only config, not the entire package (avoids bundling BullMQ workers)
import { setMailConfig } from "@moix197/mailer/config";
import { brand } from "@moix197/product";

type MailpitGuardEnv = Partial<Record<"SMTP_URL" | "NEXTAUTH_URL" | "BASE_URL", string>>;

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);

function getHostname(url: string | undefined): string | null {
    if (!url) return null;
    try {
        return new URL(url).hostname.toLowerCase();
    } catch {
        return null;
    }
}

function isLoopbackHost(hostname: string): boolean {
    return LOOPBACK_HOSTS.has(hostname) || hostname.endsWith(".localhost");
}

/** True when SMTP_URL targets the local Mailpit container while the app URL is public. */
function isMailpitOnPublicUrl(env: MailpitGuardEnv): boolean {
    if (getHostname(env.SMTP_URL) !== "mailpit") return false;
    const appHost = getHostname(env.NEXTAUTH_URL || env.BASE_URL);
    return appHost !== null && !isLoopbackHost(appHost);
}

// setupMailer runs on every API request; the warning is logged once per process.
let mailpitWarningLogged = false;

function warnIfMailpitOnPublicUrl(): void {
    const { SMTP_URL, NEXTAUTH_URL, BASE_URL } = process.env;
    if (mailpitWarningLogged || !isMailpitOnPublicUrl({ SMTP_URL, NEXTAUTH_URL, BASE_URL })) return;
    mailpitWarningLogged = true;
    console.error(
        "[mailer] ERROR: SMTP_URL points at the local Mailpit container but the app URL is public: " +
            "emails will not be delivered; set a real SMTP_URL",
    );
}

function setupMailer() {
    setMailConfig({
        awsAccessKeyId: process.env.AWS_SES_ACCESS_KEY_ID,
        awsSecretAccessKey: process.env.AWS_SES_SECRET_ACCESS_KEY,
        awsRegion: process.env.AWS_SES_REGION,
        emailFrom: process.env.EMAIL_FROM,
        smtpUrl: process.env.SMTP_URL,
        appName: brand.name,
        accentColor: brand.emailColor,
    });
    warnIfMailpitOnPublicUrl();
}

export { setupMailer, isMailpitOnPublicUrl };
