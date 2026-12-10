const config = {
	awsAccessKeyId: "",
	awsSecretAccessKey: "",
	awsRegion: "",
	emailFrom: "",
	smtpUrl: ""
};

type MailConfig = typeof config;

function setMailConfig({
	awsAccessKeyId = "",
	awsSecretAccessKey = "",
	awsRegion = "",
	emailFrom = "",
	smtpUrl = ""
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
}

function getMailConfig() {
	return config;
}

export { setMailConfig, getMailConfig };
export type { MailConfig };
