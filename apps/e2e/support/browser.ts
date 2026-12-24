import type { Browser, BrowserContext, BrowserContextOptions, Route } from "@playwright/test";
import { readSetting } from "./settings";
import { isRefusedNotifications, withoutRefusedNotifications, type PageProblem } from "./knownErrors";

/** A browser of its own: no cookies or storage shared with another. */
export interface OpenBrowser {
    context: BrowserContext;
    /** What went wrong on its pages so far. */
    readProblems: () => PageProblem[];
}

const isPayPal = (host: string) => host === "www.paypal.com" || host === "www.sandbox.paypal.com";

/** PayPal's pages come from the stand-in; nothing else outside the app is loaded. */
async function answerOutsideRequest(route: Route): Promise<void> {
    const url = new URL(route.request().url());
    if (!isPayPal(url.hostname)) return route.abort("blockedbyclient");
    const response = await route.fetch({ url: `${readSetting("E2E_PAYPAL_URL")}${url.pathname}${url.search}` });
    await route.fulfill({ response });
}

export async function openBrowser(browser: Browser, options: BrowserContextOptions = {}): Promise<OpenBrowser> {
    const appUrl = readSetting("E2E_APP_URL");
    const context = await browser.newContext({ baseURL: appUrl, ...options });
    const problems: PageProblem[] = [];
    const refused: string[] = [];
    await context.route((url) => url.origin !== appUrl && url.protocol.startsWith("http"), answerOutsideRequest);
    context.on("weberror", (error) => problems.push({ text: String(error.error()), url: error.page()?.url() ?? "" }));
    context.on("console", (message) => {
        if (message.type() === "error") problems.push({ text: message.text(), url: message.location().url });
    });
    context.on("response", (response) => {
        if (isRefusedNotifications(response)) refused.push(response.url());
    });
    return { context, readProblems: () => withoutRefusedNotifications(problems, refused) };
}
