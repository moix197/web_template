import { defineConfig, devices } from "@playwright/test";

const isCi = Boolean(process.env.CI);

export default defineConfig({
    testDir: "./tests",
    outputDir: "./.output/results",
    globalSetup: "./setup/globalSetup.ts",
    // Each test makes its own people and workspaces, so they can run side by side.
    fullyParallel: true,
    workers: 2,
    // A test that only passes the second time is a broken test.
    retries: 0,
    forbidOnly: isCi,
    timeout: 60_000,
    // Before the CI job's own limit, so that the report is still written.
    globalTimeout: 10 * 60_000,
    expect: { timeout: 15_000 },
    reporter: [["list"], ["html", { open: "never", outputFolder: "./.output/report" }], ...(isCi ? [["github"] as const] : [])],
    use: {
        ...devices["Desktop Chrome"],
        actionTimeout: 15_000,
        navigationTimeout: 30_000,
        locale: "en-US",
        timezoneId: "America/New_York",
        screenshot: "only-on-failure",
        trace: "retain-on-failure",
    },
    projects: [
        { name: "setup", testMatch: "platform.setup.ts" },
        { name: "payments", testMatch: "core/payments.spec.ts", dependencies: ["setup"] },
        { name: "core", testDir: "./tests/core", testIgnore: "payments.spec.ts" },
        { name: "example app", testDir: "./tests/example" },
        { name: "this app", testDir: "./tests/product" },
    ],
});
