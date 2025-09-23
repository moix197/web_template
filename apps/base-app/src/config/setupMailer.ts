import { setMailConfig } from "@moix197/mailer";

function setupMailer() {
	setMailConfig({
		mailUser: process.env.GMAIL_USER,
		mailPassword: process.env.GMAIL_APP_PASSWORD,
		emailFrom: process.env.EMAIL_FROM,
	});
}

export { setupMailer };
