import { setMailConfig } from "@moix197/mailer";

function setupMailer() {
    setMailConfig({
        mailUser: process.env.MAIL_APP_USER,
        mailPassword: process.env.MAIL_APP_PASSWORD,
        emailFrom: process.env.EMAIL_FROM,
    });
}

export { setupMailer };
