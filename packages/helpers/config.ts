const config = { mailUser: "", mailPassword: "", emailFrom: "" };

function setMailConfig({ mailUser = "", mailPassword = "", emailFrom = "" }) {
	if (mailUser) {
		config.mailUser = mailUser;
	}

	if (mailPassword) {
		config.mailPassword = mailPassword;
	}

	if (emailFrom) {
		config.emailFrom = emailFrom;
	}
}

function getMailConfig() {
	return config;
}

export { setMailConfig, getMailConfig };
