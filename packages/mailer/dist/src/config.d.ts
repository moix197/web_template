declare function setMailConfig({ mailUser, mailPassword, emailFrom }: {
    mailUser?: string;
    mailPassword?: string;
    emailFrom?: string;
}): void;
declare function getMailConfig(): {
    mailUser: string;
    mailPassword: string;
    emailFrom: string;
};
export { setMailConfig, getMailConfig };
//# sourceMappingURL=config.d.ts.map