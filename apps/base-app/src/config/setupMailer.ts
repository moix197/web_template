// Import only config, not the entire package (avoids bundling BullMQ workers)
import { setMailConfig } from "@moix197/mailer/src/config";

function setupMailer() {
    setMailConfig({
        awsAccessKeyId: process.env.AWS_SES_ACCESS_KEY_ID,
        awsSecretAccessKey: process.env.AWS_SES_SECRET_ACCESS_KEY,
        awsRegion: process.env.AWS_SES_REGION,
        emailFrom: process.env.EMAIL_FROM,
        smtpUrl: process.env.SMTP_URL,
    });
}

export { setupMailer };
