import { rmSync } from "node:fs";
import path from "node:path";
import { startMailbox } from "../standins/mailbox";
import { startPayPal } from "../standins/paypal/server";
import { OUTPUT, startApp } from "./app";
import { createDatabase } from "./database";
import { findFreePorts } from "./ports";

/** What a run leaves besides the report and the app's log. All of it is made up. */
function removeLeftovers(): void {
    for (const name of ["uploads", "platform.json", "system-owner.json"]) rmSync(path.join(OUTPUT, name), { recursive: true, force: true });
}

/** Starts everything the tests need and returns how to stop it again. Only what was started here is stopped. */
export default async function globalSetup(): Promise<() => Promise<void>> {
    const started: { stop: () => void | Promise<void> }[] = [];
    const stopAll = async () => {
        for (const part of started.splice(0).reverse()) await part.stop();
        removeLeftovers();
    };
    try {
        const database = await createDatabase();
        started.push(database);
        const mailbox = await startMailbox();
        started.push(mailbox);
        // After the parts that choose a port themselves, so none of them takes one of these.
        const [port = 0, paypalPort = 0] = await findFreePorts(2);
        const appUrl = `http://127.0.0.1:${port}`;
        started.push(await startPayPal(appUrl, paypalPort));
        started.push(await startApp({ port, smtpPort: mailbox.smtpPort, paypalPort, database }));

        // Playwright hands these to every worker.
        process.env.E2E_APP_URL = appUrl;
        process.env.E2E_MAILBOX_URL = mailbox.url;
        process.env.E2E_PAYPAL_URL = `http://127.0.0.1:${paypalPort}`;
        process.env.E2E_DATABASE = JSON.stringify({ uri: database.uri, name: database.name, runId: database.runId });
    } catch (error) {
        await stopAll();
        throw error;
    }
    return stopAll;
}
