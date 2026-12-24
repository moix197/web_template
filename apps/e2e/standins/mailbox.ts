import http from "node:http";
import net from "node:net";
import { listenLocally } from "../setup/ports";

export interface Mail {
    to: string[];
    subject: string;
    html: string;
}

/** `=3D` and soft line ends (RFC 2045), as nodemailer writes long HTML lines. */
function decodeQuotedPrintable(text: string): string {
    const bytes = text.replace(/=\r?\n/g, "").replace(/=([0-9A-F]{2})/gi, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)));
    return Buffer.from(bytes, "latin1").toString("utf8");
}

const readHeader = (head: string, name: string) => new RegExp(`^${name}:\\s*(.*(?:\\r\\n[ \\t].*)*)`, "im").exec(head)?.[1]?.replace(/\r\n[ \t]+/g, " ") ?? "";

/** The parts of a mail, a mail inside a mail included. */
function readParts(source: string): { type: string; body: string }[] {
    const split = source.indexOf("\r\n\r\n");
    const head = source.slice(0, split);
    const body = source.slice(split + 4);
    const type = readHeader(head, "Content-Type");
    const boundary = /boundary="?([^";]+)"?/i.exec(type)?.[1];
    if (boundary) {
        const parts = body.split(`--${boundary}`).slice(1, -1);
        return parts.flatMap((part) => readParts(part.replace(/^\r\n/, "")));
    }
    const encoding = readHeader(head, "Content-Transfer-Encoding").toLowerCase();
    if (encoding === "base64") return [{ type, body: Buffer.from(body, "base64").toString("utf8") }];
    return [{ type, body: encoding === "quoted-printable" ? decodeQuotedPrintable(body) : body }];
}

function readMail(source: string, to: string[]): Mail {
    const html = readParts(source).find(({ type }) => type.startsWith("text/html"))?.body ?? "";
    return { to, subject: readHeader(source, "Subject"), html };
}

/** The part of SMTP a mailer uses to hand over a mail (RFC 5321). */
function receiveMails(socket: net.Socket, onMail: (mail: Mail) => void) {
    let buffer = "";
    let to: string[] = [];
    let readingMail = false;
    const say = (line: string) => socket.write(`${line}\r\n`);

    function takeLine(): boolean {
        const mark = readingMail ? "\r\n.\r\n" : "\r\n";
        const end = buffer.indexOf(mark);
        if (end < 0) return false;
        const text = buffer.slice(0, end);
        buffer = buffer.slice(end + mark.length);
        if (readingMail) {
            onMail(readMail(text.replace(/^\.\./gm, "."), to));
            [to, readingMail] = [[], false];
            say("250 kept");
        } else if (/^RCPT TO:/i.test(text)) {
            to.push(/<([^>]*)>/.exec(text)?.[1]?.toLowerCase() ?? "");
            say("250 ok");
        } else if (/^DATA/i.test(text)) {
            readingMail = true;
            say("354 go on");
        } else if (/^QUIT/i.test(text)) socket.end("221 bye\r\n");
        else say("250 ok");
        return true;
    }

    socket.setEncoding("latin1").on("error", () => socket.destroy());
    socket.on("data", (chunk) => {
        buffer += chunk.toString();
        while (takeLine());
    });
    say("220 mailbox of the browser tests");
}

/** Takes every mail the app sends. `GET /?to=<address>` gives those of one person, the newest last. */
export async function startMailbox() {
    const mails: Mail[] = [];
    const smtp = net.createServer((socket) => receiveMails(socket, (mail) => mails.push(mail)));
    const reader = http.createServer((request, response) => {
        const to = new URL(request.url ?? "/", "http://mailbox").searchParams.get("to") ?? "";
        response.setHeader("content-type", "application/json");
        response.end(JSON.stringify(mails.filter((mail) => mail.to.includes(to.toLowerCase()))));
    });
    const smtpPort = await listenLocally(smtp);
    const readerPort = await listenLocally(reader);
    return {
        smtpPort,
        url: `http://127.0.0.1:${readerPort}`,
        stop: () => {
            smtp.close();
            reader.close();
            reader.closeAllConnections();
        },
    };
}
