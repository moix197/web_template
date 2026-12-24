import { uiStrings } from "@moix197/i18n";
import { expectAccessible } from "../../support/accessibility";
import { contactTexts } from "../../support/appSettings";
import { makeContact, unique } from "../../support/people";
import { rowOf } from "../../support/screens";
import { expect, test } from "../../support/test";

const { auth, nav, preferences } = uiStrings;

test("the pages before signing in are accessible", async ({ newVisitor }) => {
    const { page } = await newVisitor();
    await page.goto("/");
    await expect(page.getByRole("main").or(page.getByRole("heading")).first()).toBeVisible();
    await expectAccessible(page, "the landing page");
    await page.goto("/login");
    await expect(page.getByRole("button", { name: auth.sendMagicLink.en })).toBeVisible();
    await expectAccessible(page, "the sign-in page");
});

test("the main pages of the dashboard are accessible", async ({ newPerson }) => {
    const owner = await newPerson();
    const workspace = await owner.createWorkspace();
    const name = unique("Grace");
    const { _id } = await owner.create("contacts", workspace, makeContact(name));
    const { page } = owner;

    await owner.open(workspace);
    await expect(page.getByRole("link", { name: nav.home.en, exact: true })).toBeVisible();
    await expectAccessible(page, "the home page");

    await owner.open(workspace, "/contacts");
    await expect(rowOf(page, name)).toBeVisible();
    await expectAccessible(page, "a list");

    await owner.open(workspace, `/contacts/${_id}`);
    await expect(page.getByRole("textbox", { name: contactTexts.name, exact: true })).toHaveValue(name);
    await expectAccessible(page, "an item");

    await owner.open(workspace, "/contacts/new");
    await expect(page.getByRole("textbox", { name: contactTexts.name, exact: true })).toBeVisible();
    await expectAccessible(page, "a form for a new item");

    await owner.open(workspace, "/manage");
    await page.getByRole("tab", { name: "Members" }).click();
    await expect(rowOf(page, owner.email)).toBeVisible();
    await expectAccessible(page, "the members of the workspace");

    await owner.open(workspace, "/settings/preferences");
    await expect(page.getByText(preferences.userPreferences.en)).toBeVisible();
    await expectAccessible(page, "the preferences");
});
