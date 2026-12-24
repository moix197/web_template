type Setting = "E2E_APP_URL" | "E2E_MAILBOX_URL" | "E2E_PAYPAL_URL" | "E2E_DATABASE" | "E2E_APP_SETTINGS";

/** What `setup/globalSetup.ts` started, as every worker of Playwright sees it. */
export function readSetting(name: Setting): string {
    const value = process.env[name];
    if (!value) throw new Error(`${name} is missing. Start the tests with "npm run test:e2e".`);
    return value;
}
