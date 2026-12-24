const config = {
	awsAccessKeyId: "",
	awsSecretAccessKey: "",
	awsRegion: "",
	emailFrom: "",
	smtpUrl: "",
	/** Name shown in emails that are not given one; the app sets its brand. */
	appName: "App",
	/** Buttons, links and headings of emails that are not given a colour (6-digit hex). */
	accentColor: "#3b82f6",
};

type MailConfig = typeof config;

function setMailConfig({
	awsAccessKeyId = "",
	awsSecretAccessKey = "",
	awsRegion = "",
	emailFrom = "",
	smtpUrl = "",
	appName = "",
	accentColor = "",
}) {
	if (awsAccessKeyId) {
		config.awsAccessKeyId = awsAccessKeyId;
	}

	if (awsSecretAccessKey) {
		config.awsSecretAccessKey = awsSecretAccessKey;
	}

	if (awsRegion) {
		config.awsRegion = awsRegion;
	}

	if (emailFrom) {
		config.emailFrom = emailFrom;
	}

	if (smtpUrl) {
		config.smtpUrl = smtpUrl;
	}

	if (appName) {
		config.appName = appName;
	}

	// Ends up inside style attributes: anything but a plain hex colour is ignored
	if (/^#[0-9a-f]{6}$/i.test(accentColor)) {
		config.accentColor = accentColor;
	}
}

function getMailConfig() {
	return config;
}

export { setMailConfig, getMailConfig };
export type { MailConfig };
