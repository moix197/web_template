import { uiStrings } from "@moix197/i18n";
import { expect, test } from "../../support/test";

const { auth, nav, preferences } = uiStrings;

test("the sign-in page speaks the visitor's language", async ({ newVisitor }) => {
    for (const [locale, language] of [["en-US", "en"], ["es-ES", "es"]] as const) {
        const { page } = await newVisitor({ locale });
        await page.goto("/login");
        await expect(page.getByRole("button", { name: auth.sendMagicLink[language] })).toBeVisible();
        await expect(page.locator("html")).toHaveAttribute("lang", language);
    }
});

test("somebody changes the language of the dashboard to Spanish", async ({ newPerson }) => {
    const person = await newPerson();
    const workspace = await person.createWorkspace();
    const { page } = person;
    await person.open(workspace, "/settings/preferences");
    await expect(page.getByText(preferences.userPreferences.en)).toBeVisible();
    await page.getByRole("combobox", { name: "Locale" }).click();
    await page.getByRole("option", { name: "Español" }).click();
    await expect(page.getByText(preferences.userPreferences.es)).toBeVisible();

    // It stays, on every page.
    await person.open(workspace);
    await expect(page.getByRole("link", { name: nav.home.es, exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: nav.home.en, exact: true })).toHaveCount(0);
});
