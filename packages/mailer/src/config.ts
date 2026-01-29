const config = {
	awsAccessKeyId: "",
	awsSecretAccessKey: "",
	awsRegion: "",
	emailFrom: ""
};

function setMailConfig({
	awsAccessKeyId = "",
	awsSecretAccessKey = "",
	awsRegion = "",
	emailFrom = ""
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
}

function getMailConfig() {
	return config;
}

export { setMailConfig, getMailConfig };