declare function getMailer(): any;
type InviteEmailParams = {
    to: string;
    workspaceName: string;
    approveUrl: string;
};
declare function sendWorkspaceInviteEmail({ to, workspaceName, approveUrl, }: InviteEmailParams): Promise<{
    messageId: any;
    response: any;
}>;
export { sendWorkspaceInviteEmail, getMailer };
//# sourceMappingURL=mailer.d.ts.map