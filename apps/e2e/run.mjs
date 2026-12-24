// Builds the app, fetches the browser if it is missing, and runs the browser tests.
//   npm run test:e2e [-- --no-build] [-- any option of `playwright test`]
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { cleanEnv } from "./setup/cleanEnv.mjs";

const APP = path.join(import.meta.dirname, "../base-app");
const require = createRequire(import.meta.url);

function run(script, args, options) {
    const { status, error } = spawnSync(process.execPath, [script, ...args], { stdio: "inherit", ...options });
    if (error) throw error;
    if (status !== 0) process.exit(status ?? 1);
}

/** The same build as for Docker, without the build settings of this computer. */
function buildApp() {
    const next = createRequire(path.join(APP, "package.json")).resolve("next/dist/bin/next");
    run(next, ["build"], { cwd: APP, env: cleanEnv({ NODE_ENV: "production", QUEUE_DRIVER: "inline", NEXT_PUBLIC_REALTIME_DRIVER: "none" }) });
}

const args = process.argv.slice(2);
const playwright = require.resolve("@playwright/test/cli");

if (!args.includes("--no-build")) buildApp();
else if (!existsSync(path.join(APP, ".next/standalone/apps/base-app/server.js"))) {
    console.error("There is no build to test yet. Run it once without --no-build.");
    process.exit(1);
}
// Does nothing when the browser is there already.
run(playwright, ["install", "--only-shell", "chromium"], { cwd: import.meta.dirname });
run(playwright, ["test", ...args.filter((arg) => arg !== "--no-build")], { cwd: import.meta.dirname });
