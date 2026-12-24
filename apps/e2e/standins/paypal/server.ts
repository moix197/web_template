import http from "node:http";
import { isRecord } from "../../setup/isRecord";
import { listenLocally } from "../../setup/ports";
import { answerApiCall } from "./api";
import { SDK_SCRIPT, decide, showApprovalPage } from "./buyerPages";
import { announceSubscription, deliver } from "./messages";
import { PayPalRecords, type Choice } from "./records";

interface Reply {
    status: number;
    type: string;
    text: string;
}

const html = (text: string | undefined): Reply => ({ status: text ? 200 : 404, type: "text/html", text: text ?? "Unknown payment" });
const json = (body: unknown, status = 200): Reply => ({ status, type: "application/json", text: body === undefined ? "" : JSON.stringify(body) });

async function readText(request: http.IncomingMessage): Promise<string> {
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(chunk);
    return Buffer.concat(chunks).toString("utf8");
}

const isChoice = (value: string | null): value is Choice => value === "pay" || value === "declined-card" || value === "cancel";

/** What the buyer's browser asks for. */
function answerBuyer({ pathname, searchParams }: URL, text: string, records: PayPalRecords, appUrl: string): Reply | undefined {
    if (pathname === "/sdk/js") return { status: 200, type: "text/javascript", text: SDK_SCRIPT };
    if (pathname === "/checkoutnow") return html(showApprovalPage(searchParams.get("token") ?? "", records));
    if (pathname === "/webapps/billing/subscriptions") return html(showApprovalPage(searchParams.get("ba_token") ?? "", records));
    const id = searchParams.get("id") ?? "";
    const record = records.orders.get(id) ?? records.subscriptions.get(id);
    if (pathname === "/buyer/known") return json({}, record ? 200 : 404);
    if (pathname !== "/buyer/decide") return undefined;
    const choice = new URLSearchParams(text).get("choice");
    if (!record || !isChoice(choice)) return html(undefined);
    const answer = html(decide(record, choice));
    if ("plan" in record && record.status === "ACTIVE") announceSubscription(record, records, appUrl).catch(console.error);
    return answer;
}

/** What only the tests ask: the messages sent so far, and to send one again. */
async function answerTest({ pathname, searchParams }: URL, records: PayPalRecords, appUrl: string): Promise<Reply | undefined> {
    if (pathname === "/tests/messages") return json([...records.messages.values()].filter(({ about }) => about === searchParams.get("about")));
    if (pathname === "/tests/subscription") return json(records.subscriptions.get(searchParams.get("id") ?? "") ?? null);
    const message = records.messages.get(searchParams.get("id") ?? "");
    if (pathname === "/tests/repeat" && message) return json({ status: await deliver(message, appUrl) });
    return undefined;
}

/** PayPal's sandbox, as far as the app uses it. It runs outside the app, on a port of this computer. */
export async function startPayPal(appUrl: string, port: number) {
    const records = new PayPalRecords();
    async function answer(request: http.IncomingMessage): Promise<Reply> {
        const url = new URL(request.url ?? "/", "http://paypal");
        const text = await readText(request);
        const known = answerBuyer(url, text, records, appUrl) ?? (await answerTest(url, records, appUrl));
        if (known) return known;
        const parsed: unknown = request.headers["content-type"]?.startsWith("application/json") && text ? JSON.parse(text) : {};
        const called = answerApiCall(request.method ?? "GET", url.pathname, request.headers.authorization, isRecord(parsed) ? parsed : {}, records);
        if (!called) console.error(`[e2e] the PayPal stand-in does not know ${request.method} ${url.pathname}`);
        return called ? json(called.body, called.status) : json({ name: "NOT_IMPLEMENTED_BY_STAND_IN" }, 501);
    }
    const server = http.createServer((request, response) => {
        answer(request).then(
            ({ status, type, text }) => response.writeHead(status, { "content-type": type, "access-control-allow-origin": "*" }).end(text),
            (error: unknown) => response.writeHead(500).end(String(error)),
        );
    });
    await listenLocally(server, port);
    return {
        stop: () => {
            server.close();
            server.closeAllConnections();
        },
    };
}
