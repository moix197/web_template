import { devices, type Page } from "@playwright/test";
import { uiStrings } from "@moix197/i18n";
import { readLink, waitForMail } from "../../support/mail";
import { contactTexts } from "../../support/appSettings";
import { unique } from "../../support/people";
import { expect, test } from "../../support/test";

const { auth, forms, nav } = uiStrings;

/** On a phone nothing may stick out sideways: the page would slide under the thumb. */
const expectFits = (page: Page) =>
    expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), "pixels wider than the screen").toBeLessThanOrEqual(0);

test("signing in and adding a contact on a phone", async ({ newVisitor }) => {
    const person = await newVisitor({ ...devices["Pixel 7"], locale: "en-US" });
    const { page, email } = person;
    await page.goto("/");
    await expectFits(page);
    await page.goto("/login");
    await page.getByRole("textbox", { name: forms.email.en }).fill(email);
    await page.getByRole("button", { name: auth.sendMagicLink.en }).tap();
    await page.goto(readLink(await waitForMail(email), "/auth/verify"));
    await expect(page.getByText(nav.noWorkspaceWelcome.en)).toBeVisible();
    await expectFits(page);

    const workspace = await person.createWorkspace();
    await person.open(workspace);
    // The side menu is closed on a phone.
    await expect(page.getByRole("link", { name: nav.home.en, exact: true })).toHaveCount(0);
    await page.getByRole("button", { name: nav.toggleNavigationMenu.en }).tap();
    await expect(page.getByRole("link", { name: nav.home.en, exact: true })).toBeVisible();
    if (contactTexts.menu) {
        await page.getByRole("button", { name: "Library" }).tap();
        await page.getByRole("link", { name: contactTexts.menu, exact: true }).tap();
        await expect(page).toHaveURL(/\/contacts$/);
        await expectFits(page);
    }

    const name = unique("Grace");
    await person.open(workspace, "/contacts/new");
    await page.getByRole("textbox", { name: contactTexts.name, exact: true }).fill(name);
    await expectFits(page);
});
