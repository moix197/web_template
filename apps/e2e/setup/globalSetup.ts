import { startMailbox } from "../standins/mailbox";
import { startPayPal } from "../standins/paypal/server";
import { startApp } from "./app";
import { createDatabase } from "./database";
import { findFreePorts } from "./ports";

/** Starts everything the tests need and returns how to stop it again. Only what was started here is stopped. */
export default async function globalSetup(): Promise<() => Promise<void>> {
    const started: { stop: () => void | Promise<void> }[] = [];
    const stopAll = async () => {
        for (const part of started.splice(0).reverse()) await part.stop();
    };
    try {
        const [port = 0, paypalPort = 0] = await findFreePorts(2);
        const appUrl = `http://127.0.0.1:${port}`;
        const database = await createDatabase();
        started.push(database);
        const mailbox = await startMailbox();
        started.push(mailbox);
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
