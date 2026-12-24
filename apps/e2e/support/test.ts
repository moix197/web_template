// What every test file imports instead of `@playwright/test`.
import { test as base, expect, type BrowserContextOptions } from "@playwright/test";
import { randomBytes } from "node:crypto";
import { openBrowser, type OpenBrowser } from "./browser";
import { Person } from "./people";

type Options = BrowserContextOptions & { email?: string };

interface Fixtures {
    /** Somebody new who is not signed in, in a browser of their own. */
    newVisitor: (options?: Options) => Promise<Person>;
    /** Somebody new who is signed in and has no workspace yet. */
    newPerson: (options?: Options) => Promise<Person>;
    /** For a test that provokes errors on purpose: pages may log the errors `text` matches. */
    expectPageError: (text: RegExp) => void;
}

export const test = base.extend<Fixtures & { expectedErrors: RegExp[] }>({
    expectedErrors: async ({}, use) => {
        await use([]);
    },
    expectPageError: async ({ expectedErrors }, use) => {
        await use((text) => void expectedErrors.push(text));
    },
    newVisitor: async ({ browser, expectedErrors }, use, testInfo) => {
        const opened: OpenBrowser[] = [];
        await use(async ({ email, ...options } = {}) => {
            const own = await openBrowser(browser, options);
            opened.push(own);
            return new Person(email ?? `person-${randomBytes(6).toString("hex")}@example.com`, own.context, await own.context.newPage());
        });
        const problems = opened.flatMap((own) => own.readProblems()).filter(({ text }) => !expectedErrors.some((expected) => expected.test(text)));
        // After a failure they stay open for Playwright's pictures; it then starts a new browser.
        if (testInfo.status === testInfo.expectedStatus && problems.length === 0) await Promise.all(opened.map(({ context }) => context.close()));
        expect(problems, "errors on the pages").toEqual([]);
    },
    newPerson: async ({ newVisitor }, use) => {
        await use(async (options) => {
            const person = await newVisitor(options);
            await person.signIn();
            return person;
        });
    },
});

export { expect };
