import { spawn, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { cpSync, createWriteStream, mkdirSync } from "node:fs";
import path from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { WEBHOOK_ID } from "../standins/paypal/messages";
import { cleanEnv } from "./cleanEnv.mjs";
import { testSettings } from "../support/appSettings";
import { openOwnDatabase, type TestDatabase } from "./database";

export const SYSTEM_OWNER = "system-owner@example.com";
/** Playwright empties `.output/results` itself; the app's log and uploads are beside it. */
export const OUTPUT = path.join(import.meta.dirname, "../.output");
const BUILT_APP = path.join(import.meta.dirname, "../../base-app/.next/standalone/apps/base-app");
const SOURCE = path.join(import.meta.dirname, "../../base-app");
const START_LIMIT_MS = 60_000;
const STOP_LIMIT_MS = 10_000;

interface AppOptions {
    port: number;
    smtpPort: number;
    paypalPort: number;
    database: TestDatabase;
}

/** Made-up values only; the names are explained in the root README. */
function appSettings({ port, smtpPort, paypalPort, database }: AppOptions): Record<string, string> {
    const url = `http://127.0.0.1:${port}`;
    const secret = randomBytes(32).toString("hex");
    return {
        // First, so that the app cannot replace one of core's.
        ...testSettings.environment,
        PORT: String(port),
        HOSTNAME: "127.0.0.1",
        BASE_URL: url,
        NEXTAUTH_URL: url,
        APP_SECRET: secret,
        NEXTAUTH_SECRET: secret,
        DB_CONN_STRING: database.uri,
        DB_NAME: database.name,
        SYSTEM_OWNER_EMAIL: SYSTEM_OWNER,
        SMTP_URL: `smtp://127.0.0.1:${smtpPort}`,
        EMAIL_FROM: "app@example.com",
        PAYPAL_WEBHOOK_ID: WEBHOOK_ID,
        QUEUE_DRIVER: "inline",
        NEXT_PUBLIC_REALTIME_DRIVER: "none",
        UPLOADS_ROOT_PATH: path.join(OUTPUT, "uploads"),
        // All tests come from one computer, so the limits for the whole site would stop them.
        RATE_LIMIT_NO_IP_SEND_MAGIC_LINK: "10000",
        RATE_LIMIT_NO_IP_VERIFY_OTP: "10000",
        E2E_PAYPAL_PORT: String(paypalPort),
        E2E_ALLOWED_PORTS: [port, smtpPort, paypalPort, database.port].join(","),
    };
}

async function waitUntilHealthy(url: string, server: ChildProcess): Promise<void> {
    const end = Date.now() + START_LIMIT_MS;
    while (Date.now() < end) {
        if (server.exitCode !== null) throw new Error("The app stopped while starting. Its log: apps/e2e/.output/app.log");
        const isHealthy = await fetch(`${url}/api/health`).then(({ ok }) => ok, () => false);
        if (isHealthy) return;
        await wait(100);
    }
    throw new Error("The app did not start in time. Its log: apps/e2e/.output/app.log");
}

function stopApp(server: ChildProcess): Promise<void> {
    if (server.exitCode !== null || server.signalCode !== null) return Promise.resolve();
    return new Promise((resolve) => {
        const force = setTimeout(() => server.kill("SIGKILL"), STOP_LIMIT_MS);
        server.once("exit", () => {
            clearTimeout(force);
            resolve();
        });
        server.kill();
    });
}

/** Starts the built app (Next's standalone server, as in the Docker image) and waits until it answers. */
export async function startApp(options: AppOptions) {
    await (await openOwnDatabase(options.database)).close();
    mkdirSync(path.join(OUTPUT, "uploads"), { recursive: true });
    // The Docker image copies these two folders the same way.
    cpSync(path.join(SOURCE, ".next/static"), path.join(BUILT_APP, ".next/static"), { recursive: true });
    cpSync(path.join(SOURCE, "public"), path.join(BUILT_APP, "public"), { recursive: true });

    const guard = path.join(import.meta.dirname, "networkGuard.cjs");
    const server = spawn(process.execPath, ["-r", guard, "server.js"], { cwd: BUILT_APP, env: cleanEnv(appSettings(options)), stdio: ["pipe", "pipe", "pipe"] });
    const log = createWriteStream(path.join(OUTPUT, "app.log"));
    server.stdout.pipe(log, { end: false });
    server.stderr.pipe(log, { end: false });
    const stop = () => stopApp(server);
    try {
        await waitUntilHealthy(`http://127.0.0.1:${options.port}`, server);
    } catch (error) {
        await stop();
        throw error;
    }
    return { stop };
}
