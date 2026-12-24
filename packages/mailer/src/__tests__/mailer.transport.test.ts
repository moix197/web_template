import { describe, it, expect, vi, beforeEach } from "vitest";

// Stub only the SES client (no network); keep the real SendEmailCommand and
// the real nodemailer SES transport so config-shape mismatches fail here.
const send = vi.fn();
vi.mock("@aws-sdk/client-sesv2", async () => {
    const actual = await vi.importActual<typeof import("@aws-sdk/client-sesv2")>("@aws-sdk/client-sesv2");
    return {
        ...actual,
        SESv2Client: class {
            config = { region: async () => "eu-west-1" };
            send = send;
        },
    };
});

import { SendEmailCommand } from "@aws-sdk/client-sesv2";
import { setMailConfig } from "../config";
import { getMailer, sendCustomEmail } from "../mailer";

describe("mailer SES transport (real nodemailer)", () => {
    beforeEach(() => {
        send.mockReset().mockResolvedValue({ MessageId: "x" });
        setMailConfig({
            awsAccessKeyId: "id",
            awsSecretAccessKey: "secret",
            awsRegion: "eu-west-1",
            emailFrom: "from@example.com",
        });
    });

    it("sends a raw message through SendEmailCommand", async () => {
        const info = await getMailer().sendMail({
            from: "from@example.com",
            to: "to@example.com",
            subject: "Hello",
            html: "<p>Body</p>",
        });

        expect(send).toHaveBeenCalledTimes(1);
        const command = send.mock.calls[0]![0];
        expect(command).toBeInstanceOf(SendEmailCommand);
        expect(command.input.Destination.ToAddresses).toEqual(["to@example.com"]);
        expect(command.input.Content.Raw.Data.toString()).toContain("Subject: Hello");
        expect(info.messageId).toContain("x@");
    });

    it("writes a long unsubscribe address whole, and none into other emails", async () => {
        const url = `https://a-long-name.app.example.com/api/unsubscribe/daily-summary?token=${"aB3_-".repeat(12)}`;
        const mail = { to: "to@example.com", subject: "Hello", html: "<p>Body</p>" };
        await sendCustomEmail({ ...mail, headers: { "List-Unsubscribe": `<${url}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" } });
        await sendCustomEmail(mail);
        const [withLink, without] = send.mock.calls.map(([command]) => String(command.input.Content.Raw.Data));
        // A header may go on in the next line, after white space
        const headers = withLink!.split("\r\n\r\n")[0]!.replace(/\r\n[ \t]+/g, " ").split("\r\n");
        expect(headers).toContain(`List-Unsubscribe: <${url}>`);
        expect(headers).toContain("List-Unsubscribe-Post: List-Unsubscribe=One-Click");
        expect(without).not.toContain("List-Unsubscribe");
    });
});
