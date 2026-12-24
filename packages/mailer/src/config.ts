const config = {
	awsAccessKeyId: "",
	awsSecretAccessKey: "",
	awsRegion: "",
	emailFrom: "",
	smtpUrl: "",
	/** Name shown in emails that are not given one; the app sets its brand. */
	appName: "App",
};

type MailConfig = typeof config;

function setMailConfig({
	awsAccessKeyId = "",
	awsSecretAccessKey = "",
	awsRegion = "",
	emailFrom = "",
	smtpUrl = "",
	appName = "",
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
}

function getMailConfig() {
	return config;
}

export { setMailConfig, getMailConfig };
export type { MailConfig };
